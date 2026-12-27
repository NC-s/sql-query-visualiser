# SQL Query Visualiser

[Open the demo](https://nc-s.github.io/sql-query-visualiser/) · [Compare five HK$910 plans](https://nc-s.github.io/sql-query-visualiser/?lang=en&scenario=lookup&min=910&section=compare&planA=narrow&planB=covered&control=1) · [繁體中文](https://nc-s.github.io/sql-query-visualiser/?lang=zh-Hant&scenario=lookup&min=910&section=compare&planA=narrow&planB=covered&control=1)

**Would SQL Server choose the index that cost 717 reads?** With just the non-covering index available, SQL Server scanned the heap in **90 logical reads**. After adding a covering index, it chose a seek in **6 reads**. Both queries returned the same 712 Mong Kok orders of HK$910 or more.

The **717 vs 6** comparison forces each index with an `INDEX` hint. The key-only index could filter by branch and amount, but SQL Server had to fetch each order ID from the heap.

| Indexes available | Index hint | Source path | Logical reads |
| --- | --- | --- | ---: |
| None | None | Table scan of 32,768 synthetic orders | 90 |
| Key only | None | Table scan | **90** |
| Key only | `ix_keys` | Index seek (5) and 712 RID lookup reads | 717 |
| Both | `ix_covered` | Index seek with `INCLUDE (order_id)` | 6 |
| Both | None | Covering index seek | **6** |

Two runs of the [five-query batch](sql/verify-910-control.sql) on SQL Server 2022 Developer 16.0.4335.5 produced identical [source counters](src/control.json). All five result sets matched in each run. The [original 12 plan recordings](src/measurements.json) remain separate. Logical reads include repeated page visits and exclude writes to the result tables. They cannot predict a production speedup.

![Forced index seeks alongside five measured plans, with the two optimiser choices highlighted](docs/comparison.webp)

## Reproduce the comparison

- **Browser** · Open [index.html](index.html) locally and press **T** for the 30-second tour. The page model counts distinct pages, so it favours the key-only index at HK$910. Compare the recorded reads to see why the two rankings differ. No sign-in or database is required.
- **SQL Server** · Run [verify-910-control.sql](sql/verify-910-control.sql) with **F5** in a fresh SSMS test session with SHOWPLAN permission and **Include Actual Execution Plan** off. Confirm 712 matches and `All five result sets agree`. In **Messages**, read the logical reads for `#NcsQueryLabOrders`. Plans and reads can vary by instance.
- **Original comparison** · The four-query examples for [HK$910](sql/verify-910.sql) and [HK$500](sql/verify.sql) are still available. The [capture guide](docs/guide.md#optional-local-recapture) explains how to verify the recorded counters locally.

## How it works

```mermaid
flowchart LR
  A["Seeded orders and filters"] --> B["Browser page model"]
  A --> C["Generated SQL"]
  C -->|Run in SQL Server| D["Recorded operator counters"]
  B --> E["Comparison"]
  D --> E
```

[Lab guide](docs/guide.md) · [Architecture](docs/architecture.md) · [Design decisions](docs/design-decisions.md)

Imported execution plans stay in the browser tab. Shared links include only supported settings and built-in plan IDs. Keep raw plans private because they can contain SQL text and object names.

## Verify the build

With Node.js 20+ run the following commands from the repository root. If Chromium is already installed, set `CHROME` to its executable path and skip the browser download.

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
node scripts/check.cjs
```

**26 tests passed** in the local Node.js and Chromium run. The checks cover 756 filter combinations, 12 recorded plans, the separate five-query control, SQL downloads, private imports, both languages and mobile layouts. They verify generated files against source. SQL Server execution is a separate step. After editing the source, rebuild with `node scripts/build.cjs`.

## 繁體中文

[開啟旺角 HK$910 五組對照](https://nc-s.github.io/sql-query-visualiser/?lang=zh-Hant&scenario=lookup&min=910&section=compare&planA=narrow&planB=covered&control=1) 或下載後開啟 `index.html`，按 **T** 跟隨導覽。

只有非覆蓋索引時，SQL Server 選擇全表掃描，邏輯讀取 **90 次**。加入覆蓋索引後，SQL Server 自行選用該索引，讀取 **6 次**。以 `INDEX` 提示強制使用非覆蓋索引，才出現 **717 次**讀取，其中 5 次用於索引搜尋，712 次用於回表取得訂單編號。

按「下載五組對照 SQL」或在 SSMS 測試連線執行[五組測試批次](sql/verify-910-control.sql)。兩次實測的存取路徑及讀取數一致，每次五組查詢均傳回相同的 712 筆訂單。這些合成資料的讀取數無法直接推算正式環境的延遲。詳見[操作指南](docs/guide.md#繁體中文)。
