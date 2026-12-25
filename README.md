# SQL Query Visualiser

The same 4,027 orders can touch **256, 36 or 292 distinct simulated pages**. Explore which index columns make the difference, then try changing the filters and the cost of maintaining each design.

Open [index.html](index.html) from a downloaded copy in a browser. The whole demo runs locally with synthetic data. It needs no database, sign-in, server or build. The button marked **繁中** switches to Traditional Chinese.

## A two-minute walkthrough

1. Start with **Targeted seek**. Compare the table scan with an index on branch and total that also includes the order ID.
2. Select **Non-covering**. The same query now fetches orders from all 256 table pages in addition to 36 index pages. **Same IDs** confirms that the results agree.
3. Choose **Pin design**, then **Covering**. The pinned design is compared with your next design using the same filters and dataset.
4. Open **Dataset** in the query builder. Change the branch distribution or number of orders to see how selectivity changes.
5. In **Write cost**, update order totals with two additional indexes. Inspect the counting assumptions before interpreting the numbers.

Choose **Guide** to step through five worked examples, starting with 7,994 lookups and 3,967 rows removed by a residual filter. Use **Back** to revisit a decision. Editing a setting leaves the guided sequence.

## Share a scenario

Append a query to the file address. On a hosted copy, **Copy link** copies the full scenario URL. The offline version provides just the query so it never shares your local path.

| Query | Opens |
|---|---|
| `?lang=zh-Hant&scenario=lookup` | Non-covering index in Traditional Chinese |
| `?lang=en&scenario=filter` | Branch-only index with a post-lookup filter |
| `?scenario=prefix` | All branches with no predicate on the first key |
| `?scenario=writes` | Maintenance costs for 1,000 order updates |
| `?lang=zh-Hant&step=1` | First step in the guided optimisation |

## Compare with SQL Server

[sql/verify.sql](sql/verify.sql) is a standalone SQL Server batch for the default example. **Copy batch** in the app generates the corresponding batch for the current data and query. The browser does not execute it.

Open a fresh SQL Server 2016+ test session, enable the actual execution plan if wanted, and run the complete batch. It creates a connection-local temporary heap, populates it with deterministic orders, and measures four SELECT paths. The first and last let the optimiser choose. Two intermediate statements force individual indexes to illustrate specific alternatives.

Read the **Messages** pane for `#NcsQueryLabOrders` under each statement. Expect 32,768 input rows, 4,027 matching orders and a result-set agreement message for the default batch. A row mismatch raises an error. The batch drops its own temporary heap after use. Disconnecting the session also releases its local temp objects.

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
node --test tests/integration.test.cjs
```

The tests exercise JavaScript, SQL generation, browser interactions, accessibility controls, locale changes and responsive layouts. Verification on a live SQL Server remains a separate manual test.

Read [Architecture](docs/architecture.md) and [Design decisions](docs/design-decisions.md) for model assumptions and trade-offs.

## 繁體中文

下載後用瀏覽器開啟 `index.html`，按「繁中」和「導覽」。兩個索引方案與全表掃描會比對每一個訂單編號。在「調整查詢」切換資料量與分布，再到「寫入成本」比較維護代價。

頁數代表模擬中觸及的不同頁面。若要在 SQL Server 驗證，按「複製測試批次」，在新的測試連線執行整個批次，對照四次查詢的實際統計。批次僅建立本機暫存資料表和資料表變數。
