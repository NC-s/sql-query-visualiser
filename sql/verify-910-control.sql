-- SQL Query Visualiser | SQL Server 2016+ | Run the entire batch in a fresh session.
-- Uses a local temporary heap and table variables only. No permanent objects.
-- Use a test database with SHOWPLAN permission. Keep Include Actual Execution Plan OFF (Ctrl+M toggles it).
-- Run once (F5). Save each of five STATISTICS XML results as a separate .sqlplan or .xml file.
-- Messages shows STATISTICS IO and TIME. Compare execution times separately from compilation.
-- Browser counts model distinct fixed-capacity pages. Do not expect equal IO figures.
-- Each measured query writes to a separate table variable for result comparison.
-- Read the statistics for #NcsQueryLabOrders. Index builds are outside the measured statements.
-- Rows 32768 | Profile retail | Focus covering index.

IF OBJECT_ID('tempdb..#NcsQueryLabOrders') IS NOT NULL
   THROW 51000, 'Temporary name in use. Start a new session.', 1;
DECLARE @hadNoCount int = @@OPTIONS & 512;
SET NOCOUNT ON;
DECLARE @expected int = 712, @n int = 32768, @i int = 0;
DECLARE @scale bigint = 4294967296, @seed bigint = 20261225, @draw bigint;
DECLARE @baseline TABLE (order_id int NOT NULL, branch_id int NOT NULL, total_hkd int NOT NULL);
DECLARE @keychoice TABLE (order_id int NOT NULL, branch_id int NOT NULL, total_hkd int NOT NULL);
DECLARE @narrow TABLE (order_id int NOT NULL, branch_id int NOT NULL, total_hkd int NOT NULL);
DECLARE @covered TABLE (order_id int NOT NULL, branch_id int NOT NULL, total_hkd int NOT NULL);
DECLARE @automatic TABLE (order_id int NOT NULL, branch_id int NOT NULL, total_hkd int NOT NULL);

BEGIN TRY
CREATE TABLE #NcsQueryLabOrders (order_id int NOT NULL, branch_id int NOT NULL, total_hkd int NOT NULL);
-- Use the same two integer draws per order as the offline model.
WHILE @i < @n
BEGIN
    SET @seed = (1664525 * @seed + 1013904223) % @scale;
    SET @draw = @seed * 100;
    SET @seed = (1664525 * @seed + 1013904223) % @scale;
    INSERT INTO #NcsQueryLabOrders (order_id, branch_id, total_hkd)
    VALUES (100001 + @i, CASE
      WHEN @draw < 30 * @scale THEN 1
      WHEN @draw < 54 * @scale THEN 2
      WHEN @draw < 71 * @scale THEN 3
      WHEN @draw < 85 * @scale THEN 4
      WHEN @draw < 95 * @scale THEN 5
      ELSE 6 END, 1 + (@seed * 999 / @scale));
    SET @i = @i + 1;
END;

PRINT '1. Before indexing | heap';
SET STATISTICS IO ON;
SET STATISTICS TIME ON;
SET STATISTICS XML ON;
INSERT INTO @baseline
SELECT order_id, branch_id, total_hkd
FROM #NcsQueryLabOrders
WHERE branch_id = 2
  AND total_hkd >= 910
OPTION (RECOMPILE);
SET STATISTICS XML OFF;
SET STATISTICS TIME OFF;
SET STATISTICS IO OFF;
IF (SELECT COUNT(*) FROM @baseline) <> @expected THROW 51001, 'Unexpected reference count.', 1;

CREATE NONCLUSTERED INDEX ix_keys
ON #NcsQueryLabOrders (branch_id, total_hkd);
PRINT '2a. Key-only index available | optimiser choice';
SET STATISTICS IO ON;
SET STATISTICS TIME ON;
SET STATISTICS XML ON;
INSERT INTO @keychoice
SELECT order_id, branch_id, total_hkd
FROM #NcsQueryLabOrders
WHERE branch_id = 2
  AND total_hkd >= 910
OPTION (RECOMPILE);
SET STATISTICS XML OFF;
SET STATISTICS TIME OFF;
SET STATISTICS IO OFF;

PRINT '2b. Key-only index | forced for comparison';
SET STATISTICS IO ON;
SET STATISTICS TIME ON;
SET STATISTICS XML ON;
INSERT INTO @narrow
SELECT order_id, branch_id, total_hkd
FROM #NcsQueryLabOrders WITH (INDEX(ix_keys))
WHERE branch_id = 2
  AND total_hkd >= 910
OPTION (RECOMPILE);
SET STATISTICS XML OFF;
SET STATISTICS TIME OFF;
SET STATISTICS IO OFF;

CREATE NONCLUSTERED INDEX ix_covered
ON #NcsQueryLabOrders (branch_id, total_hkd)
INCLUDE (order_id);
PRINT '3. Covering index | forced for comparison';
SET STATISTICS IO ON;
SET STATISTICS TIME ON;
SET STATISTICS XML ON;
INSERT INTO @covered
SELECT order_id, branch_id, total_hkd
FROM #NcsQueryLabOrders WITH (INDEX(ix_covered))
WHERE branch_id = 2
  AND total_hkd >= 910
OPTION (RECOMPILE);
SET STATISTICS XML OFF;
SET STATISTICS TIME OFF;
SET STATISTICS IO OFF;

PRINT '4. After indexing | optimiser choice';
SET STATISTICS IO ON;
SET STATISTICS TIME ON;
SET STATISTICS XML ON;
INSERT INTO @automatic
SELECT order_id, branch_id, total_hkd
FROM #NcsQueryLabOrders
WHERE branch_id = 2
  AND total_hkd >= 910
OPTION (RECOMPILE);
SET STATISTICS XML OFF;
SET STATISTICS TIME OFF;
SET STATISTICS IO OFF;

IF (SELECT COUNT(*) FROM @keychoice) <> @expected
   OR EXISTS (SELECT * FROM @baseline EXCEPT SELECT * FROM @keychoice)
   OR EXISTS (SELECT * FROM @keychoice EXCEPT SELECT * FROM @baseline)
   THROW 51002, 'Unexpected results in keychoice plan.', 1;
IF (SELECT COUNT(*) FROM @narrow) <> @expected
   OR EXISTS (SELECT * FROM @baseline EXCEPT SELECT * FROM @narrow)
   OR EXISTS (SELECT * FROM @narrow EXCEPT SELECT * FROM @baseline)
   THROW 51002, 'Unexpected results in narrow plan.', 1;
IF (SELECT COUNT(*) FROM @covered) <> @expected
   OR EXISTS (SELECT * FROM @baseline EXCEPT SELECT * FROM @covered)
   OR EXISTS (SELECT * FROM @covered EXCEPT SELECT * FROM @baseline)
   THROW 51002, 'Unexpected results in covered plan.', 1;
IF (SELECT COUNT(*) FROM @automatic) <> @expected
   OR EXISTS (SELECT * FROM @baseline EXCEPT SELECT * FROM @automatic)
   OR EXISTS (SELECT * FROM @automatic EXCEPT SELECT * FROM @baseline)
   THROW 51002, 'Unexpected results in automatic plan.', 1;
SELECT @n AS source_rows, @expected AS matching_orders, 'All five result sets agree' AS verification;
DROP TABLE #NcsQueryLabOrders;
IF @hadNoCount = 0 SET NOCOUNT OFF;
END TRY
BEGIN CATCH
    SET STATISTICS XML OFF;
    SET STATISTICS TIME OFF;
    SET STATISTICS IO OFF;
    IF OBJECT_ID('tempdb..#NcsQueryLabOrders') IS NOT NULL DROP TABLE #NcsQueryLabOrders;
    IF @hadNoCount = 0 SET NOCOUNT OFF;
    THROW;
END CATCH;
