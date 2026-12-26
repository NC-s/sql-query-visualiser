# SQL Query Visualiser

[Open the demo](https://nc-s.github.io/sql-query-visualiser/) · [Compare the HK$910 plans](https://nc-s.github.io/sql-query-visualiser/?lang=en&scenario=lookup&min=910&section=compare&planA=narrow&planB=covered) · [繁體中文](https://nc-s.github.io/sql-query-visualiser/?lang=zh-Hant&scenario=lookup&min=910&section=compare&planA=narrow&planB=covered)

**Why did an index seek cost more reads than a table scan?** The query needed the order ID for 712 Mong Kok orders of HK$910 or more. The key-only index could filter by branch and total, but each match required another trip to the heap for its ID.

| Access path | Source logical reads | What the plan did |
| --- | ---: | --- |
| Heap before indexing | 90 | Scanned 32,768 synthetic orders |
| Forced key-only index | 717 | 5 seek reads plus 712 RID lookup reads |
| Forced covering index | 6 | Read `order_id` directly via `INCLUDE` |
| Optimiser choice with both indexes | 6 | Used an index seek without an index hint |

All four queries returned the same rows. These are [recorded measurements](src/measurements.json) from one SQL Server 2022 Developer run (16.0.4335.5). The two `INDEX` hints isolate the cost of lookups. The figures measure logical reads, including repeated page visits. They cannot predict a production speedup.

![HK$910 comparison showing the two forced indexes, the controls and the SQL download](docs/comparison.webp)

## Reproduce the comparison

- **Browser** · Open [index.html](index.html) locally and press **T** for the 30-second tour. The page model counts distinct pages, so it favours the key-only index at HK$910. Compare the recorded reads to see why the two rankings differ. No sign-in or database is required.
- **SQL Server** · Run [verify-910.sql](sql/verify-910.sql) once with **F5** in a fresh SSMS test session with SHOWPLAN permission and **Include Actual Execution Plan** off. The batch creates temporary data, verifies all four result sets and reports 712 matches. Check `#NcsQueryLabOrders` under **Messages**. Plans and reads can vary by instance. [verify.sql](sql/verify.sql) retains the HK$500 example.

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

**23 tests passed** in the local Node.js and Chromium run. The checks cover 756 filter combinations, 12 recorded plans, SQL downloads, private imports, both languages and mobile layouts. They verify generated files against source. SQL Server execution is a separate step. After editing the source, rebuild with `node scripts/build.cjs`.

## 繁體中文

[開啟旺角 HK$910 對照](https://nc-s.github.io/sql-query-visualiser/?lang=zh-Hant&scenario=lookup&min=910&section=compare&planA=narrow&planB=covered) 或下載後開啟 `index.html`，按 **T** 跟隨導覽。兩個指定索引的查詢都傳回 712 筆訂單。非覆蓋索引需要逐筆回表，邏輯讀取共 717 次。覆蓋索引包含訂單編號，只讀取 6 次。全表掃描讀取 90 次，建立兩個索引後由 SQL Server 自行選擇則讀取 6 次。

按「下載 HK$910 測試 SQL」或使用[測試批次](sql/verify-910.sql)，即可在 SSMS 測試連線一次驗證四組結果。以上數字來自單次合成資料實測，無法直接推算正式環境的延遲。詳見[操作指南](docs/guide.md#繁體中文)。
