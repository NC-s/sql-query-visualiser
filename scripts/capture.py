"""Capture the three lab cases on a local SQL Server test instance.

Only the loopback interface is supported. The generated JSON contains physical
operator names, counts and timings. Plans, SQL text and host details stay local.
Requires python-tds and Node.js. Use an English-language test login with SHOWPLAN.
"""
from pathlib import Path
import argparse
import getpass
import json
import os
import re
import subprocess
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
CASES = (500, 900, 910)
TARGETS = ("baseline", "narrow", "covered", "automatic")
GENERATE = """
const config=require('./src/scenarios'), engine=require('./src/engine');
const state={...config.make('seek'),min:Number(process.argv[1])};
const report=engine.dataset(state.size,state.skew).compare(state);
process.stdout.write(require('./src/sql').build(state,report.rows.length).batch);
"""


def batch(minimum):
    return subprocess.check_output(
        ["node", "-e", GENERATE, str(minimum)], cwd=ROOT, text=True)


def record(connection, minimum, output):
    plans, reads, verified = [], [], None
    with connection.cursor() as cursor:
        cursor.execute(batch(minimum))
        while True:
            if cursor.description:
                for row in cursor.fetchall():
                    if len(row) == 1 and "ShowPlanXML" in str(row[0]):
                        plans.append(row[0])
                    elif len(row) == 3 and row[2] == "All four result sets agree":
                        verified = row[:2]
            if not cursor.nextset():
                break
        for _, msg in cursor.messages:
            match = re.search(r"Table '#NcsQueryLabOrders[^']*'.*?logical reads (\d+)", str(msg))
            if match:
                reads.append(int(match.group(1)))
    if len(plans) != 4 or len(reads) != 4 or not verified:
        raise ValueError("Expected four plans, four source reads and a successful equality check")
    files = []
    for target, xml in zip(TARGETS, plans):
        root = ET.fromstring(xml)
        stmt = root.find(".//{*}StmtSimple")
        if stmt is None or "INSERT INTO @" + target not in stmt.get("StatementText", ""):
            raise ValueError("Unexpected statement or order")
        runtime = stmt.find(".//{*}QueryTimeStats")
        if runtime is None or not stmt.findall(".//{*}RunTimeCountersPerThread"):
            raise ValueError("Actual execution counters required")
        path = output / f"{minimum}-{target}.sqlplan"
        path.write_text(xml, encoding="utf-16")
        files.append(path.name)
    return dict(min=minimum, size=verified[0], rows=verified[1], reads=reads, files=files)


def main():
    import pytds
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--port", type=int, default=1433)
    args.add_argument("--user", required=True)
    args.add_argument("--out", type=Path, required=True, help="New private folder outside this repository")
    options = args.parse_args()
    folder = options.out.resolve()
    if folder == ROOT or ROOT in folder.parents:
        args.error("Store private plans outside this repository")
    folder.mkdir(mode=0o700, exist_ok=False)
    password = os.environ.get("LAB_SQL_PASSWORD") or getpass.getpass("Test login password ")
    results = []
    for minimum in CASES:
        with pytds.connect("127.0.0.1", database="tempdb", user=options.user, password=password,
                           port=options.port, timeout=90, login_timeout=8, autocommit=True) as con:
            with con.cursor() as q:
                q.execute("SELECT CAST(SERVERPROPERTY('ProductVersion') AS varchar(50))")
                version, = q.fetchone()
            run = record(con, minimum, folder)
            print(minimum, run["rows"], run["reads"], flush=True)
            results.append(run)
    (folder / "measurements.json").write_text(
        json.dumps(dict(version=version, captures=results), indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
