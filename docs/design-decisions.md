# Design decisions

## Compare the same orders

Counting rows alone could miss a substitution. Each run checks the exact order IDs against a scan of the same immutable dataset. Changing filters, volume or skew also re-runs a pinned design to prevent a stale baseline. Result previews are in order ID order for readability. Display sorting and index construction are excluded from read totals.

## Separate simulation from execution

A sorted array with binary lower-bound search makes candidate selection easy to inspect. Fixed capacity keeps each page map legible. This model omits B-tree depth, varying record width, read-ahead, cache eviction and the query optimiser. A covering index on a real database may require more leaf pages than a narrower one. The displayed percentage is a change in the count of distinct simulated pages only.

The SQL Server comparison uses the same seeded data and intentionally different access choices. The two forced alternatives isolate possible designs. The original before and after statements show the optimiser’s choice with no indexes and with both. A separate HK$910 run adds the missing intermediate choice. With just the key-only index available and no index hint, SQL Server scanned the heap in 90 reads. Forcing the key-only index cost 717 reads. Table variables hold each result so the script can compare both directions using EXCEPT and verify row counts. For actual IO inspect the source heap's statistics separately from result capture.

## Interpret evidence in its own units

For the matching Mong Kok case at HK$910 the non-covering index touches 253 distinct simulated pages. SQL Server records 717 source logical reads, including 712 RID lookups. The model counts each page once, whereas SQL Server can revisit the same page many times. Separate columns preserve that distinction. Only the built-in cases have reconciled source IO totals, since a private execution tree can contain multiple sources and writes.

The plan comparison highlights changes in operator counts and per-execution row estimates. It leaves the two trees in their original order. This avoids treating unrelated nodes as equivalents simply because they appeared at the same position. Timing and read counters cannot establish a general speedup from a single capture.

## Keep write work visible

The write panel counts logical leaf-entry edits and the field bytes represented by those edits. It compares a heap with no secondary indexes against a covering and a key-only design, optionally supplemented by one branch index and one total index. These additional copies are counted even when redundant. They are not candidates in the read model.

- An insert or delete adds one edit per index.
- A key update removes and replaces an entry, counting two edits.
- An update to an included field edits one entry.
- A field absent from the index costs no index edits.

Each affected leaf entry counts four bytes per integer key or included column. The calculation excludes row locators, physical record headers, page splits, locks, log volume, table writes and latency. Field bytes illustrate relative payload size. They are not a prediction of disk traffic.

## Keep the offline file portable

The distributed HTML contains scripts, SVG symbols, styles and the SQL generator. It runs without installation, a connection or credentials. Sharing from a local file exposes only a query string. Hosting the file enables full links. Mobile controls start collapsed so the comparison fits in the first viewport, while keyboard navigation and the guided sequence remain available.
