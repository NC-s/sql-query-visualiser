# SQL Query Visualiser

The same 4,027 orders can touch **256, 36 or 292 distinct simulated pages**. Explore which index columns make the difference, then try changing the filters and the cost of maintaining each design.

Open [index.html](index.html) from a downloaded copy in a browser. The whole demo runs locally with synthetic data. It needs no database, sign-in, server or build. The button marked **繁中** switches to Traditional Chinese.

## A two-minute walkthrough

1. Start with **Targeted seek**. Compare the table scan with an index on branch and total that also includes the order ID.
2. Select **Non-covering**. The same query now fetches orders from all 256 table pages in addition to 36 index pages. **Same IDs** confirms that the results agree.
3. Choose **Pin design**, then **Covering**. The pinned design is compared with your next design using the same filters and dataset.
4. Open **Dataset** in the query builder. Change the branch distribution or number of orders to see how selectivity changes.
5. In **Write cost**, update order totals with two additional indexes. Inspect the counting assumptions before interpreting the numbers.

Choose **Guide** to step through five worked examples, starting with 7,994 lookups and 3,967 rows removed by a residual filter. Use **Back** to revisit a decision. In step 5 set **Other indexes** to **None** or use **Remove extras**. Compare 4,000 → 2,000 entry edits and 32,000 → 24,000 field bytes, then choose **Finish**. Of the two extra indexes, only the one on total needs updating. Other setting changes leave the guide.

## Find the tipping point

Open **Tipping point** below the plan. The amber curve shows all 101 minimum totals at HK$10 intervals. The dashed line is the table scan. Drag across the chart, use the arrow keys or choose one of the two amounts. The query builder, maps, results, generated SQL and share link follow the selected minimum. **Zoom in** isolates the crossover.

| Mong Kok minimum | Matching orders | Index pages | Heap pages | Non-covering pages | Scan pages |
|---|---|---|---|---|---|
| HK$900 | 815 | 11 | 246 | 257 | 256 |
| HK$910 | 712 | 11 | 242 | 253 | 256 |

With 32,768 retail orders and branch first, the higher minimum skips four more heap pages. The index now touches fewer pages than a scan. These points bracket a change in this simulation only. SQL Server chooses a plan using its own estimates and costs. Try a branch-only key to see a flat curve when the total filter runs after lookup.

## Share a scenario

Append a query to the file address. On a hosted copy, **Copy link** copies the full scenario URL. The offline version provides just the query so it never shares your local path.

| Query | Opens |
|---|---|
| `?lang=zh-Hant&scenario=lookup` | Non-covering index in Traditional Chinese |
| `?lang=en&scenario=filter` | Branch-only index with a post-lookup filter |
| `?scenario=prefix` | All branches with no predicate on the first key |
| `?scenario=writes` | Maintenance costs for 1,000 order updates |
| `?step=5&extras=0` | Guided write comparison after removing both extras |
| `?scenario=lookup&min=900` | Just before the simulated crossover |
| `?lang=zh-Hant&step=1` | First step in the guided optimisation |

## Recorded plans

Open **Actual Execution Plan** and select a minimum order amount. Select any of the four cards to inspect its operator tree. Imported files can replace that view locally. The simulation and the recordings are independent.

A local SQL Server 2022 Developer 16.0.4335.5 instance ran the lab against 32,768 seeded synthetic orders in tempdb. All four statements returned identical rows at each threshold. The columns count source-table logical reads from STATISTICS IO.

| Minimum | Rows | Heap scan | Non-covering | Covering | Optimiser choice |
| --- | ---: | ---: | ---: | ---: | ---: |
| HK$500 | 4,027 | 90 | 4,041 | 16 | 16 |
| HK$900 | 815 | 90 | 820 | 6 | 6 |
| HK$910 | 712 | 90 | 717 | 6 | 6 |

The first non-covering plan performed 14 index reads plus 4,027 RID lookups. The simulated crossing between 900 and 910 did not occur in the measured logical reads. Estimated and actual row counts can differ. The source reads exclude inserts into the result table variables. Statement timings include that work. Each capture is one observation on this instance. It gives no guarantee about latency elsewhere.

### Optional local recapture

Use Python 3.10+, python-tds, Node.js and Playwright. Use a local test login with English messages and SHOWPLAN on tempdb. The helper connects only to the loopback interface. It prompts for a password if LAB_SQL_PASSWORD is unset. Choose a fresh private directory outside the checkout. Keep raw XML private.

```sh
python3 -m pip install python-tds
python3 scripts/capture.py --port 1433 --user lab_reader --out ../private-plans
node scripts/summarise.cjs ../private-plans > ../comparison.json
```

Compare that summary with `src/measurements.json`. Only numeric fields, recognised operators, fixed labels, runtime flags and the engine version are used. The summary tool checks operator reads against the source IO messages and verifies the root row counts for each plan. Keep the recorded file and its interpretation together when updating the example.

## Compare with SQL Server

[sql/verify.sql](sql/verify.sql) is a standalone SQL Server batch for the default example. **Copy batch** in the app generates the corresponding batch for the current data and query. The browser does not execute it.

1. Use a fresh SQL Server 2016+ test session with permission to execute the statements, create local temporary tables and use SHOWPLAN. In SQL Server Management Studio keep **Include Actual Execution Plan** off. Ctrl+M toggles it.
2. Run the complete batch once with F5. It seeds a connection-local heap. Each of four INSERT…SELECT statements enables STATISTICS IO, TIME and XML for its own measurement. Setup, verification and index builds are outside those blocks.
3. Confirm that the default batch reports 32,768 source rows, 4,027 matching orders and agreement across all four result sets. A mismatch raises an error. The batch drops its own heap. Disconnecting also releases local temporary objects.
4. In **Messages** read logical reads for `#NcsQueryLabOrders` under each statement. Distinguish execution time from compile time. Each statement includes the cost of capturing its results in a table variable.
5. Open each of the four XML result cells and save the plan separately as a `.sqlplan` or `.xml` file. Under **Actual Execution Plan** choose **Import .sqlplan or XML**. Import files one at a time. A file containing multiple plans has a statement picker.

| Lab statement | Source access to inspect |
|---|---|
| 1 · Before indexing | Heap scan |
| 2 · Forced key-only | Index access and any RID lookup for columns absent from the index |
| 3 · Forced covering | Index access with all projected columns available |
| 4 · After indexing | The optimiser's choice among available paths |

Treat the table as an inspection guide. The imported operator tree supplies the observed choices. Compare estimated rows per execution with actual rows across all executions. A dash means the file lacks a complete counter. Recorded zeroes remain visible. A plan without runtime counters can still show estimates. Keep raw plans private because they can contain SQL text, parameters and object names. The viewer shows only recognised operator names, numeric counters, generated statement labels and tree references. **Clear plan** discards the current import. A reload or a shared URL carries no imported data.

The simulated distinct pages and write counters are educational units. Real engine statistics depend on the actual access plan, row layout and cache activity. The browser's write model is separate from the four SQL read comparisons.

## Build and test

Node.js 20+ is sufficient for deterministic builds and model tests. Run commands from this directory.

```sh
node scripts/build.cjs
node scripts/build.cjs --check
node --test tests/unit.test.cjs
```

The optional browser suite requires Playwright and its Chromium browser, or an installed Chromium binary specified in the `CHROME` environment variable.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node --test tests/integration.test.cjs tests/plans.test.cjs tests/measurements.test.cjs
```

The tests exercise JavaScript, SQL generation, browser interactions, accessibility controls, locale changes and responsive layouts. The measured examples are checked independently against the execution counters.

Read [Architecture](docs/architecture.md) and [Design decisions](docs/design-decisions.md) for model assumptions and trade-offs.

## 繁體中文

在「實際執行計劃」選 HK$500、HK$900 或 HK$910，再點選四個實測方案之一查看運算子。測試採用 SQL Server 2022 Developer 及合成資料，每組只量度一次。模擬頁數在 HK$900 至 HK$910 之間出現交叉，實際讀取則是兩個門檻都由覆蓋索引佔優。

下載後用瀏覽器開啟 `index.html`，按「繁中」和「導覽」。兩個索引方案與全表掃描會比對每一個訂單編號。在「調整查詢」切換資料量與分布，再到「寫入成本」比較維護代價。

頁數代表模擬中觸及的不同頁面。若要在 SQL Server 驗證，按「複製測試批次」，在新的測試連線執行整個批次，對照四次查詢的實際統計。批次僅建立本機暫存資料表和資料表變數。

在導覽第五步選擇「移除額外索引」，比較項目變動由 4,000 降至 2,000 和欄位位元組由 32,000 降至 24,000，然後按「完成」。在「查詢臨界點」切換 HK$900 與 HK$910，非覆蓋索引由 257 頁降至 253 頁，全表掃描維持 256 頁。這個交叉點只適用於此模擬。

在 SSMS 使用有 SHOWPLAN 權限的測試連線，保持「包括實際執行計劃」關閉。批次會分別擷取四個查詢的 STATISTICS IO、TIME 和 XML。把四個 XML 結果分別另存為 .sqlplan 或 .xml，逐一匯入「實際執行計劃」。查看來源運算子的估計與實際列數、邏輯讀取、CPU 和經過時間。「—」代表檔案沒有完整數據。只在瀏覽器內分析，分享連結不會包含匯入內容。

The **NC-s / Portfolio** link opens the existing public projects section in a new tab in the selected language. The link contains no local file path or scenario data. Running the demo itself needs no network access.
