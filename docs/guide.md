# SQL Query Visualiser · Lab guide

[Overview](../README.md) · [Architecture](architecture.md) · [Design decisions](design-decisions.md)

Open [index.html](../index.html) from a downloaded copy in a browser. The whole demo runs locally with synthetic data. It needs no database, sign-in, server or build. The button marked **繁中** switches to Traditional Chinese.

Choose **30s tour** from the top of the page or directly in Compare. If you have a local file open in A or B, the last step uses the recorded table to preserve your imported comparison. **Engineering notes** explains the trade-offs. Press **?** for keyboard shortcuts.

Press **T** to start the tour, **N** for engineering notes or **L** to copy the current setup. During the tour, use **Space** to pause or resume, **←** and **→** to move between steps and **Esc** to exit. Select **Keyboard shortcuts** to disable page shortcuts. The tour runs on the actual controls and leaves the example open for editing.

| Section | What to inspect |
| --- | --- |
| Simulation | Distinct pages, exact order IDs, the index key and the cost of writes |
| SQL Server Results | Twelve recorded execution plans, a separate HK$910 control and a local ShowPlan inspector |
| Compare | Two plans side by side, including private imports, operator changes and row estimate gaps |

## A two-minute walkthrough

![Simulation of the 4,027 matching orders at HK$500, with 256, 36 and 292 distinct pages touched](simulation.webp)

1. Start with **Targeted seek**. Compare the table scan with an index on branch and total that also includes the order ID.
2. Select **Non-covering**. The same query now fetches orders from all 256 table pages in addition to 36 index pages. **Same IDs** confirms that the results agree.
3. Choose **Pin design**, then **Covering**. The pinned design is compared with your next design using the same filters and dataset.
4. Open **Dataset** in the query builder. Change the branch distribution or number of orders to see how selectivity changes.
5. In **Write cost**, update order totals with two additional indexes. Inspect the counting assumptions before interpreting the numbers.

Choose **Index lab** to step through five worked examples, starting with 7,994 lookups and 3,967 rows removed by a residual filter. Use **Back** to revisit a decision. In step 5 set **Other indexes** to **None** or use **Remove extras**. Compare 4,000 → 2,000 entry edits and 32,000 → 24,000 field bytes, then choose **Finish**. Of the two extra indexes, only the one on total needs updating. Other setting changes leave the exercise.

## Find the tipping point

Open **Tipping point** below the plan. The amber curve shows all 101 minimum totals at HK$10 intervals. The dashed line is the table scan. Drag across the chart, use the arrow keys or choose one of the two amounts. The query builder, maps, results, generated SQL and share link follow the selected minimum. **Zoom in** isolates the crossover.

| Mong Kok minimum | Matching orders | Index pages | Heap pages | Non-covering pages | Scan pages |
|---|---|---|---|---|---|
| HK$900 | 815 | 11 | 246 | 257 | 256 |
| HK$910 | 712 | 11 | 242 | 253 | 256 |

With 32,768 retail orders and branch first, the higher minimum skips four more heap pages. The index now touches fewer pages than a scan. These points bracket a change in this simulation only. SQL Server chooses a plan using its own estimates and costs. Try a branch-only key to see a flat curve when the total filter runs after lookup.

## Share a scenario

When using the offline file, select **Load setup** and paste a query from this demo. This reloads the file and clears local imports. On a hosted copy, **Copy setup** copies the full scenario URL. The offline version provides just the query so it never shares your local path.

| Query | Opens |
|---|---|
| `?lang=zh-Hant&scenario=lookup` | Non-covering index in Traditional Chinese |
| `?lang=en&scenario=filter` | Branch-only index with a post-lookup filter |
| `?scenario=prefix` | All branches with no predicate on the first key |
| `?scenario=writes` | Maintenance costs for 1,000 order updates |
| `?step=5&extras=0` | Guided write comparison after removing both extras |
| `?scenario=lookup&min=900` | Just before the simulated crossover |
| `?lang=zh-Hant&step=1` | First step in the guided optimisation |
| `?scenario=lookup&min=910&section=recorded` | Recorded non-covering plan with 717 source reads |
| `?scenario=lookup&min=910&section=compare&planA=narrow&planB=covered&control=1` | Five HK$910 queries with the two unhinted index choices highlighted |
| `?section=compare&planA=baseline&planB=covered` | Recorded heap scan alongside the covering index |
| `?min=910&view=results&page=2&zoom=1` | Orders 7–12 at HK$910 with the crossover in focus |

The query preserves the language, filters, current section, simulation tab, results page, curve zoom, pinned design and built-in plans. If an import is open, the link reopens the last built-in choice for that slot. Raw files, filenames, imported statements and counters never enter the link.

## Recorded plans

In **SQL Server Results**, choose a minimum and select any of the four plans. Thresholds follow the simulation in both directions when the dataset and query match the capture. Selecting a covering or non-covering plan updates the simulated index choice. A scan or optimiser selection changes only the inspector.

The captures use 32,768 retail orders, Mong Kok, the branch then total key and a minimum of HK$500, HK$900 or HK$910. Other settings show a separate example. **Load recorded preset** explicitly applies that example to the simulation. The recorded measurements stay fixed.

A local SQL Server 2022 Developer 16.0.4335.5 instance ran the lab against 32,768 seeded synthetic orders in tempdb. All four statements returned identical rows at each threshold. The columns count source-table logical reads from STATISTICS IO.

| Minimum | Rows | Heap scan | Non-covering | Covering | Optimiser choice |
| --- | ---: | ---: | ---: | ---: | ---: |
| HK$500 | 4,027 | 90 | 4,041 | 16 | 16 |
| HK$900 | 815 | 90 | 820 | 6 | 6 |
| HK$910 | 712 | 90 | 717 | 6 | 6 |

The first non-covering plan performed 14 index reads plus 4,027 RID lookups. The simulated crossing between 900 and 910 did not occur in the measured logical reads. Estimated and actual row counts can differ. The source reads exclude inserts into the result table variables. Statement timings include that work. Each capture is one observation on this instance. It gives no guarantee about latency elsewhere.

### Would the optimiser choose 717 reads?

[Open the five-query comparison](https://nc-s.github.io/sql-query-visualiser/?lang=en&scenario=lookup&min=910&section=compare&planA=narrow&planB=covered&control=1). The left chart compares two forced seeks. In the follow-up table, the highlighted rows hold the query constant while changing which indexes are available. With only `ix_keys`, SQL Server chose a heap scan at 90 reads. Once `ix_covered` was available, it chose a covering seek at 6 reads.

Select **Download five-query SQL** or open [verify-910-control.sql](../sql/verify-910-control.sql). The batch adds a statement labelled 2a before the forced key-only seek (2b). It uses `OPTION (RECOMPILE)` for every statement and sets an `INDEX` hint only for the two forced paths. Row counts and two-way `EXCEPT` checks compare every result with the baseline. Both runs on SQL Server 16.0.4335.5 returned identical [source counters](../src/control.json) and the same 712 orders across all five statements. The table above retains the original twelve captures.

### Compare two plans

**Model 1,000 inserts** opens a separate write comparison for the recorded branch and threshold with no extra indexes. Including the four-byte order ID raises the modelled leaf field payload from 8,000 to 12,000 bytes. Choose **Update total** to see a key change remove and reinsert entries. These figures omit locators, logs, page splits and allocation overhead.

1. Choose **Compare** or press **C**. The initial pair shows the non-covering and covering indexes. Look for the RID Lookup and Nested Loops in A. On phones the summary table compares A and B above each tree. The read summary stays visible as you inspect the operators on portrait screens.
2. Switch to HK$910. The two queries with INDEX hints returned the same 712 orders. The key-only index cost 717 source logical reads, the covering index 6. The unhinted heap scan cost 90. With both indexes available, the optimiser chose a seek with 6 reads. Select the optimiser plan in B to see it. The 713 reads on Table Insert belong to result capture and are excluded from both totals. The estimate of 1,451.63 rows exceeds the actual count by a factor of 2.04. Amber marks gaps of at least 2× and cases where only one count is zero. A RID Lookup with one estimated row per execution and 712 rows in 712 executions is on estimate.
3. To check your own pair, use **Import A** and **Import B**. Each accepts a local .sqlplan or XML file up to 8 MiB and has its own statement selector. Verify the query, data and filters in SSMS. A private plan provides operator counters. The source IO totals in the summary are available only for built-in captures.
4. **Clear A** or **Clear B** returns one side to its built-in plan. **Clear all imports** also removes the separate inspector import. Reloading the page discards all imported data.

### Optional local recapture

Run the commands from the repository root. Use Python 3.10+, python-tds, Node.js and Playwright. Use a local test login with English messages and SHOWPLAN on tempdb. The helper connects only to the loopback interface. It prompts for a password if LAB_SQL_PASSWORD is unset. Choose a fresh private directory outside the checkout. Keep raw XML private.

```sh
python3 -m pip install python-tds
python3 scripts/capture.py --port 1433 --user lab_reader --out ../private-plans
node scripts/summarise.cjs ../private-plans > ../comparison.json
```

Compare that summary with `src/measurements.json`. Only numeric fields, recognised operators, fixed labels, runtime flags and the engine version are used. The summary tool checks operator reads against the source IO messages and verifies the root row counts for each plan. Keep the recorded file and its interpretation together when updating the example.

For the independent HK$910 control, choose a new private directory. The helper verifies statement order, hints, the 712 matching rows and agreement between each source operator total and STATISTICS IO. It writes a filtered `control.json` alongside the private plans. The control summary excludes timings, raw SQL and object names. Different server versions, statistics and plans may produce different results.

```sh
python3 scripts/capture.py --control --port 1433 --user lab_reader --out ../private-control
diff -u src/control.json ../private-control/control.json
```

## Compare with SQL Server

For the original four-query comparison use [sql/verify-910.sql](../sql/verify-910.sql) or **Download HK$910 SQL** in Compare. The button follows the selected recording even when the simulation has different settings. It disappears if either comparison slot contains a local import. [sql/verify.sql](../sql/verify.sql) runs the default HK$500 example. **Copy batch** in the app generates the corresponding batch for the current data and query. The browser does not execute it.

1. Use a fresh SQL Server 2016+ test session with permission to execute the statements, create local temporary tables and use SHOWPLAN. In SQL Server Management Studio keep **Include Actual Execution Plan** off. Ctrl+M toggles it.
2. Run the complete batch once with F5. It seeds a connection-local heap. Each of the four INSERT…SELECT statements (five for the control) enables STATISTICS IO, TIME and XML for its own measurement. Setup, verification and index builds are outside those blocks.
3. Confirm 32,768 source rows and agreement across all result sets. Expect 712 matching orders at HK$910 or 4,027 at HK$500. A mismatch raises an error. The batch drops its own heap. Disconnecting also releases local temporary objects.
4. In **Messages** read logical reads for `#NcsQueryLabOrders` under each statement. Distinguish execution time from compile time. Each statement includes the cost of capturing its results in a table variable.
5. Open each XML result cell and save the plan separately as a `.sqlplan` or `.xml` file. Under **Actual Execution Plan** choose **Import .sqlplan or XML**. Use **Compare this plan as A** to reuse that selection in the comparison. If a tour or card opens a recording, **Restore import** returns to the local inspection.

| Lab statement | Source access to inspect |
|---|---|
| 1 · Before indexing | Heap scan |
| 2a · Control only | With just the key-only index, inspect the optimiser's choice without an index hint |
| 2 · Forced key-only (2b in the control) | Index access and any RID lookup for columns absent from the index |
| 3 · Forced covering | Index access with all projected columns available |
| 4 · After indexing | The optimiser's choice among available paths |

Treat the table as an inspection guide. The imported operator tree supplies the observed choices. The actual rows column sums executions. Compare the per-execution estimate with that total divided by the execution count. The viewer skips this calculation when counters are incomplete, the operator never ran or it reports multiple threads. A dash means the file lacks a complete counter. Recorded zeroes remain visible. A plan without runtime counters can still show estimates. Keep raw plans private because they can contain SQL text, parameters and object names. The viewer shows only recognised operator names, numeric counters, generated statement labels and tree references. **Clear plan** discards the inspector import. Any copies in the comparison have separate controls. A reload or a shared URL carries no imported data.

The simulated distinct pages and write counters are educational units. Real engine statistics depend on the actual access plan, row layout and cache activity. The browser's write model is separate from the SQL read comparisons.

## 繁體中文

[直接開啟旺角 HK$910 五組對照](https://nc-s.github.io/sql-query-visualiser/?lang=zh-Hant&scenario=lookup&min=910&section=compare&planA=narrow&planB=covered&control=1)。30 秒導覽會放大 HK$900 至 HK$910 的臨界點，再並列實測結果。手機直向捲動時，來源讀取摘要會保留在畫面上方。按「比較 1,000 次新增的寫入成本」可核對模擬索引欄位的寫入量由 8,000 增至 12,000 位元組。

「下載五組對照 SQL」提供[獨立測試批次](../sql/verify-910-control.sql)。在建立非覆蓋索引後，新增的第 2a 組讓 SQL Server 自行選擇。它以 90 次讀取掃描全表。第 2b 組以 `INDEX` 提示強制使用該索引，讀取 717 次。覆蓋索引建立後，SQL Server 自行選用覆蓋索引，讀取 6 次。五組皆用 `OPTION (RECOMPILE)` 重新編譯。兩次實測的路徑及讀取數一致。按 F5 執行整批，應看到 712 筆訂單和 `All five result sets agree`。

在「SQL Server 實測」選 HK$500、HK$900 或 HK$910，再點選四個實測方案之一查看運算子。原有十二組計劃使用 SQL Server 2022 Developer 及合成資料，每組只量度一次。模擬頁數在 HK$900 至 HK$910 之間出現交叉，實際讀取則是兩個門檻都由覆蓋索引佔優。

下載後用瀏覽器開啟 `index.html`，按「繁中」和「30 秒導覽」。兩個索引方案與全表掃描會比對每一個訂單編號。在「調整查詢」切換資料量與分布，再到「寫入成本」比較維護代價。

頁數代表模擬中觸及的不同頁面。若要在 SQL Server 驗證，按「複製測試批次」，在新的測試連線執行整個批次，對照四次查詢的實際統計。批次僅建立本機暫存資料表和資料表變數。

在「索引練習」第五步選擇「移除額外索引」，比較項目變動由 4,000 降至 2,000 和欄位位元組由 32,000 降至 24,000，然後按「完成」。在「查詢臨界點」切換 HK$900 與 HK$910，非覆蓋索引由 257 頁降至 253 頁，全表掃描維持 256 頁。這個交叉點只適用於此模擬。

旺角、32,768 筆一般零售訂單、索引先按分店再按金額排序，而且門檻為 HK$500、HK$900 或 HK$910 時，模擬與實測會同步選擇門檻。其他設定會顯示獨立範例。按「套用此實測設定」才會取代模擬查詢。

[HK$910 測試批次](../sql/verify-910.sql) 以 INDEX 提示分別指定兩個索引。兩組查詢都傳回相同的 712 筆訂單，非覆蓋索引讀取 717 次，覆蓋索引讀取 6 次。建立索引前，全表掃描讀取 90 次。兩個索引都可用時，讓最佳化工具自行選擇則讀取 6 次。Table Insert 的 713 次讀取屬於寫入結果，兩邊的來源讀取總數均已排除。若匯入的計劃顯示不同的根節點列數，請先核對查詢及篩選條件。

按「對照」或 C 鍵，並列比較兩個計劃。用「匯入 A」和「匯入 B」分別選擇本機檔案，每個上限 8 MiB。琥珀色標記代表每次估計列數與每次平均實際列數相差至少兩倍，或只有一方為零。缺少數據、未執行或多執行緒時不計算差距。「清除所有匯入檔案」可同時清除兩側及檢視器的資料。

在 SSMS 使用有 SHOWPLAN 權限的測試連線，保持「包括實際執行計劃」關閉。批次會為每個查詢擷取 STATISTICS IO、TIME 和 XML。把 XML 結果分別另存為 .sqlplan 或 .xml，逐一匯入「實際執行計劃」。查看來源運算子的估計與實際列數、邏輯讀取、CPU 和經過時間。「—」代表檔案沒有完整數據。只在瀏覽器內分析，分享連結不會包含匯入內容。

The **NC-s / Portfolio** link opens the existing public projects section in a new tab in the selected language. The link contains no local file path or scenario data. Running the demo itself needs no network access.
