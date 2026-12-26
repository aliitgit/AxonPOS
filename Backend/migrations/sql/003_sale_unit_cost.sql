-- Preserve the cost of each new sale in the packaging sold.
-- A legacy line has no reliable historical cost, so leave it unknown.
ALTER TABLE dbo.casherSaleItems ADD unit_cost_at_sale decimal(18,2) NULL;
