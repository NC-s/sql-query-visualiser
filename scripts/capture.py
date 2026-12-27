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
CONTROL_TARGETS = ("baseline", "keychoice", "narrow", "covered", "automatic")
GENERATE = """
const config=require('./src/scenarios'), engine=require('./src/engine');
const state={...config.make('seek'),min:Number(process.argv[1])};
const report=engine.dataset(state.size,state.skew).compare(state);
process.stdout.write(require('./src/sql').build(state,report.rows.length,{control:process.argv[2]==="control"}).batch);
"""


def batch(minimum, control=False):
    return subprocess.check_output(
        ["node", "-e", GENERATE, str(minimum), "control" if control else "original"], cwd=ROOT, text=True)


def record(connection, minimum, output, control=False):
    targets = CONTROL_TARGETS if control else TARGETS
    success = "All five result sets agree" if control else "All four result sets agree"
    plans, reads, verified = [], [], None
    with connection.cursor() as cursor:
        cursor.execute(batch(minimum, control))
        while True:
            if cursor.description:
                for row in cursor.fetchall():
                    if len(row) == 1 and "ShowPlanXML" in str(row[0]):
                        plans.append(row[0])
                    elif len(row) == 3 and row[2] == success:
                        verified = row[:2]
            if not cursor.nextset():
                break
        for _, msg in cursor.messages:
            match = re.search(r"Table '#NcsQueryLabOrders[^']*'.*?logical reads (\d+)", str(msg))
            if match:
                reads.append(int(match.group(1)))
    if len(plans) != len(targets) or len(reads) != len(targets) or not verified:
        raise ValueError(f"Expected {len(targets)} plans and IO readings plus a successful equality check")
    files = []
    for target, xml in zip(targets, plans):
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


def control_summary(version, run, folder):
    """Cross-check STATISTICS IO against the actual source operator counters.

    The output is an allowlist of scalar measurements. Exclude object names,
    statement text, host, paths and raw XML.
    """
    if not re.fullmatch(r"\d+(?:\.\d+){3}", version):
        raise ValueError("Unexpected SQL Server build identifier")
    if (run["size"], run["min"], run["rows"]) != (32768, 910, 712):
        raise ValueError("Unexpected input or output row count")
    if len(run["reads"]) != len(CONTROL_TARGETS) or len(run["files"]) != len(CONTROL_TARGETS):
        raise ValueError("Incomplete control run")
    plans = []
    for lab, reads, filename in zip(CONTROL_TARGETS, run["reads"], run["files"]):
        root = ET.fromstring((folder / filename).read_text(encoding="utf-16"))
        stmt = root.find(".//{*}StmtSimple")
        sql = stmt.get("StatementText", "")
        if f"INSERT INTO @{lab}" not in sql or "#NcsQueryLabOrders" not in sql:
            raise ValueError("Wrong comparison query")
        forced = re.search(r"WITH\s*\(INDEX\((\w+)\)\)", sql, re.I)
        expected = {"narrow": "ix_keys", "covered": "ix_covered"}.get(lab)
        if (forced.group(1) if forced else None) != expected:
            raise ValueError("Unexpected index hint")
        operators = stmt.findall(".//{*}RelOp")
        def total(op, name):
            counters = op.findall("./{*}RunTimeInformation/{*}RunTimeCountersPerThread")
            if not counters:
                raise ValueError("No execution counters")
            return sum(int(counter.attrib[name]) for counter in counters)
        if operators[0].get("PhysicalOp") != "Table Insert" or total(operators[0], "ActualRows") != run["rows"]:
            raise ValueError("Unexpected output operator or row count")
        source = []
        for op in operators:
            kind = op.get("PhysicalOp")
            if op.get("LogicalOp") == "RID Lookup":
                kind = "RID Lookup"
            if kind in ("Index Seek", "Table Scan", "Index Scan", "RID Lookup"):
                source.append(dict(op=kind, reads=total(op, "ActualLogicalReads"),
                                   rows=total(op, "ActualRows")))
        if not source or sum(op["reads"] for op in source) != reads:
            raise ValueError(f"Source counters disagree with STATISTICS IO for {lab}")
        plans.append(dict(lab=lab, reads=reads, source=source))
    return dict(version=version, min=run["min"], size=run["size"], rows=run["rows"], plans=plans)


def main():
    import pytds
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--port", type=int, default=1433)
    args.add_argument("--user", required=True)
    args.add_argument("--out", type=Path, required=True, help="New private folder outside this repository")
    args.add_argument("--control", action="store_true",
                      help="Run the five-plan HK$910 comparison in a separate test session")
    options = args.parse_args()
    folder = options.out.resolve()
    if folder == ROOT or ROOT in folder.parents:
        args.error("Store private plans outside this repository")
    folder.mkdir(mode=0o700, exist_ok=False)
    password = os.environ.get("LAB_SQL_PASSWORD") or getpass.getpass("Test login password ")
    results = []
    for minimum in ((910,) if options.control else CASES):
        with pytds.connect("127.0.0.1", database="tempdb", user=options.user, password=password,
                           port=options.port, timeout=90, login_timeout=8, autocommit=True) as con:
            with con.cursor() as q:
                q.execute("SELECT CAST(SERVERPROPERTY('ProductVersion') AS varchar(50))")
                version, = q.fetchone()
            run = record(con, minimum, folder, options.control)
            print(minimum, run["rows"], run["reads"], flush=True)
            results.append(run)
    if options.control:
        report = control_summary(version, results[0], folder)
        (folder / "control.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print("Verified five plans and equal rows. Review control.json before sharing.")
        return
    (folder / "measurements.json").write_text(
        json.dumps(dict(version=version, captures=results), indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
