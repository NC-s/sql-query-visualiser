# SQL Query Visualiser

Open `index.html` in a modern browser. The demo runs offline, with English and Traditional Chinese controls. It needs no server, database, packages or build step.

直接在瀏覽器開啟 `index.html`，按「繁中」切換介面。比較同一查詢使用全表掃描及排序索引時的讀取頁數，再檢視兩者傳回的訂單。

## Try three scenarios

| Preset | What to inspect | Distinct pages |
| --- | --- | --- |
| Targeted seek | Find Mong Kok orders of HK$500 or more, with branch first in the index. | 36 |
| Missing prefix | Search all branches for orders of HK$800 or more. Move `total_hkd` to the first position and compare. | 256 before the change |
| Lookup cost | Fetch the missing columns from the heap for the same 4,027 orders as the targeted seek. | 36 index + 256 table |

Each cell represents one page. Hover over the grid or focus it and use the arrow keys to inspect individual pages. Replay highlights pages in first-visit order within each grid. Results are paginated in order ID order. Copy SQL exports a T-SQL example for the current settings.

## Model

JavaScript generates 32,768 fictional orders with seed `20261225` and runs a full scan alongside a sorted array index. A usable leading key enables a binary lower-bound search. After the first range condition, the model checks remaining predicates one entry at a time. A covering index stores the projected columns. Otherwise a row locator leads back to the heap. Every run checks equality of the returned order IDs.

The cost counts distinct pages touched per path, including search probes and boundary checks, at 128 entries per page. The full scan always touches 256 pages. The model omits page width differences, B-tree levels, index construction, presentation sorting and optimiser decisions. The percentages describe this simulation only. SQL Server can choose a different execution plan. The page never executes SQL.
