-- sqlcmd -S 127.0.0.1,1433 -E -C -b -d CasherDB_QA -i tests/qa_reconcile.sql
-- Read-only. Limit checks to customers/items created by the integration suite.
SET NOCOUNT ON;
IF DB_NAME() <> N'CasherDB_QA' THROW 51000, 'Expected CasherDB_QA', 1;

WITH Entries AS (
    SELECT l.customer_id, l.id, l.debit, l.credit, l.balance_before, l.balance_after,
           LAG(l.balance_after,1,CONVERT(decimal(18,4),0)) OVER (PARTITION BY l.account_id ORDER BY l.id) AS previous,
           ROW_NUMBER() OVER (PARTITION BY l.account_id ORDER BY l.id DESC) AS last_row
    FROM dbo.customerLedger l
    JOIN dbo.Customers c ON c.id=l.customer_id
    WHERE c.name LIKE N'سالم QA________'
)
SELECT e.customer_id,a.current_balance,SUM(e.debit-e.credit) AS ledger,
       MAX(CASE WHEN e.last_row=1 THEN e.balance_after END) AS last_balance,
       SUM(CASE WHEN e.previous<>e.balance_before OR e.balance_after<>e.balance_before+e.debit-e.credit THEN 1 ELSE 0 END) AS broken_links
INTO #accounts
FROM Entries e JOIN dbo.customerAccounts a ON a.customer_id=e.customer_id
GROUP BY e.customer_id,a.current_balance;

SELECT ws.item_id, ws.warehouse_id, ws.current_quantity, SUM(m.quantity_change) AS movements
INTO #stock
FROM dbo.WarehouseStocks ws
JOIN dbo.items i ON i.id=ws.item_id AND i.name LIKE N'تمر QA________'
LEFT JOIN dbo.StockMovements m ON m.item_id=ws.item_id AND m.warehouse_id=ws.warehouse_id
GROUP BY ws.item_id,ws.warehouse_id,ws.current_quantity;

SELECT (SELECT COUNT(*) FROM #accounts) AS accounts_checked, (SELECT COUNT(*) FROM #stock) AS stocks_checked;
IF NOT EXISTS (SELECT 1 FROM #accounts) OR NOT EXISTS (SELECT 1 FROM #stock)
    THROW 51000, 'Run TestPOSQA first', 1;
IF EXISTS(SELECT 1 FROM #accounts WHERE current_balance<>ledger OR current_balance<>last_balance OR broken_links>0)
    THROW 51000, 'QA ledger mismatch', 1;
IF EXISTS(SELECT 1 FROM #stock WHERE current_quantity<>COALESCE(movements,0))
    THROW 51000, 'QA stock mismatch', 1;
IF EXISTS(SELECT 1 FROM dbo.Users WHERE username LIKE N'QA________' AND is_active=1 AND is_deleted=0)
    THROW 51000, 'An owner fixture is still active', 1;
PRINT 'PASS QA balances, ledger continuity, stock movements and user retirement';
