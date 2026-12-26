package handlers

import (
	"database/sql"
	"encoding/json"
	"log"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type CashboxOption struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

type CashboxGeneralEntry struct {
	SaleID           *uint   `json:"sale_id,omitempty"`
	EntryType        string  `json:"entry_type"` // "sale" | "voucher"
	TypeLabel        string  `json:"type_label"` // "فاتورة بيع" | "سند قبض"
	ReferenceNo      string  `json:"reference_no"`
	EntryDate        string  `json:"entry_date"`
	EntryTime        string  `json:"entry_time"`
	CustomerName     string  `json:"customer_name"`
	UserName         string  `json:"user_name"`
	WarehouseName    string  `json:"warehouse_name"`
	PaymentMethod    string  `json:"payment_method"`
	Subtotal         float64 `json:"subtotal"`
	DiscountTotal    float64 `json:"discount_total"`
	TotalAmount      float64 `json:"total_amount"`
	CashIn           float64 `json:"cash_in"`
	RemainingDebt    float64 `json:"remaining_debt"`
	PriceAlertsCount int     `json:"price_alerts_count"`
	HasPriceAlert    bool    `json:"has_price_alert"`
	HasDiscount      bool    `json:"has_discount"`
	HasRemainingDebt bool    `json:"has_remaining_debt"`
	Notes            string  `json:"notes"`
}

type CashboxSaleItemEntry struct {
	SaleID            uint    `json:"sale_id"`
	InvoiceNumber     string  `json:"invoice_number"`
	EntryDate         string  `json:"entry_date"`
	EntryTime         string  `json:"entry_time"`
	CustomerName      string  `json:"customer_name"`
	UserName          string  `json:"user_name"`
	ItemID            int     `json:"item_id"`
	ItemName          string  `json:"item_name"`
	ItemCode          string  `json:"item_code"`
	UnitName          string  `json:"unit_name"`
	Quantity          float64 `json:"quantity"`
	SoldUnitPrice     float64 `json:"sold_unit_price"`
	ApprovedSellPrice float64 `json:"approved_sell_price"`
	CostPrice         float64 `json:"cost_price"`
	PriceDiff         float64 `json:"price_diff"` // sold - approved
	Discount          float64 `json:"discount"`
	LineTotal         float64 `json:"line_total"`
	AlertType         string  `json:"alert_type"` // "none" | "lower_price" | "higher_price" | "below_cost"
	AlertMessage      string  `json:"alert_message"`
}

type CashboxReportSummary struct {
	SalesCount         int     `json:"sales_count"`
	VouchersCount      int     `json:"vouchers_count"`
	TotalOperations    int     `json:"total_operations"`
	SalesTotalValue    float64 `json:"sales_total_value"`
	SalesDiscountTotal float64 `json:"sales_discount_total"`
	SalesOutstanding   float64 `json:"sales_outstanding"`
	SalesCashIn        float64 `json:"sales_cash_in"`
	VouchersCashIn     float64 `json:"vouchers_cash_in"`
	TotalCashIn        float64 `json:"total_cash_in"`
	CashOnlyTotal      float64 `json:"cash_only_total"`
	OtherMethodsIn     float64 `json:"other_methods_in"`
	PriceAlertsCount   int     `json:"price_alerts_count"`
	SoldItemsCount     int     `json:"sold_items_count"`
}

func GetUserCashboxReportHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		mode := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("mode")))
		if mode == "filters" {
			users := make([]CashboxOption, 0)
			uRows, err := db.QueryContext(r.Context(), `
				SELECT id, COALESCE(NULLIF(LTRIM(RTRIM(full_name)), ''), NULLIF(LTRIM(RTRIM(username)), ''), CONCAT(N'مستخدم #', id)) AS display_name
				FROM dbo.users
				WHERE COALESCE(is_deleted, 0) = 0
				ORDER BY display_name ASC
			`)
			if err == nil {
				defer uRows.Close()
				for uRows.Next() {
					var opt CashboxOption
					if uRows.Scan(&opt.ID, &opt.Name) == nil {
						users = append(users, opt)
					}
				}
			}

			warehouses := make([]CashboxOption, 0)
			wRows, err := db.QueryContext(r.Context(), `
				SELECT id, COALESCE(NULLIF(LTRIM(RTRIM(name)), ''), CONCAT(N'مخزن #', id)) AS display_name
				FROM dbo.Warehouses
				WHERE COALESCE(is_deleted, 0) = 0
				ORDER BY display_name ASC
			`)
			if err == nil {
				defer wRows.Close()
				for wRows.Next() {
					var opt CashboxOption
					if wRows.Scan(&opt.ID, &opt.Name) == nil {
						if hasWarehouseAccess(r, int(opt.ID)) {
							warehouses = append(warehouses, opt)
						}
					}
				}
			}

			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success":    true,
				"users":      users,
				"warehouses": warehouses,
			})
			return
		}

		fromStr := strings.TrimSpace(r.URL.Query().Get("from"))
		toStr := strings.TrimSpace(r.URL.Query().Get("to"))
		entryTypeFilter := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("type"))) // all | sales | vouchers
		if entryTypeFilter == "" {
			entryTypeFilter = "all"
		}
		payMethodFilter := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("payment_method"))) // all | cash | non_cash
		onlyAlerts := strings.TrimSpace(r.URL.Query().Get("only_alerts")) == "1" || strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("only_alerts")), "true")

		priceThreshold := 250.0
		if tStr := strings.TrimSpace(r.URL.Query().Get("price_threshold")); tStr != "" {
			if parsedT, err := strconv.ParseFloat(tStr, 64); err == nil && parsedT >= 0 {
				priceThreshold = parsedT
			}
		}

		var userIDFilter *int
		if uidStr := strings.TrimSpace(r.URL.Query().Get("user_id")); uidStr != "" && uidStr != "all" {
			if uid, err := strconv.Atoi(uidStr); err == nil && uid > 0 {
				userIDFilter = &uid
			}
		}

		roleID, _ := r.Context().Value("role_id").(int)
		if roleID != 1 && userIDFilter == nil {
			if currentUID, ok := r.Context().Value("user_id").(int); ok && currentUID > 0 {
				userIDFilter = &currentUID
			}
		}

		var warehouseIDFilter *int
		if widStr := strings.TrimSpace(r.URL.Query().Get("warehouse_id")); widStr != "" && widStr != "all" {
			if wid, err := strconv.Atoi(widStr); err == nil && wid > 0 {
				warehouseIDFilter = &wid
			}
		}

		now := time.Now()
		fromDate := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
		toDate := time.Date(now.Year(), now.Month(), now.Day(), 23, 59, 59, 999999999, now.Location())

		if fromStr != "" {
			if parsed, err := time.ParseInLocation("2006-01-02", fromStr, now.Location()); err == nil {
				fromDate = time.Date(parsed.Year(), parsed.Month(), parsed.Day(), 0, 0, 0, 0, now.Location())
			}
		}
		if toStr != "" {
			if parsed, err := time.ParseInLocation("2006-01-02", toStr, now.Location()); err == nil {
				toDate = time.Date(parsed.Year(), parsed.Month(), parsed.Day(), 23, 59, 59, 999999999, now.Location())
			}
		}

		// 1. جلب تفاصيل سطور المواد المباعة ضمن فواتير المستخدم والفترة مع السعر المعتمد والكلفة
		itemQuery := `
			SELECT
				s.id AS sale_id,
				COALESCE(NULLIF(LTRIM(RTRIM(s.invoice_number)), ''), CONCAT(N'#', s.id)) AS invoice_number,
				CONVERT(VARCHAR(10), s.invoice_date, 23) AS entry_date,
				CONVERT(VARCHAR(5), s.created_at, 108) AS entry_time,
				COALESCE(NULLIF(LTRIM(RTRIM(c.name)), ''), N'زبون نقدي') AS customer_name,
				COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), NULLIF(LTRIM(RTRIM(u.username)), ''), N'غير محدد') AS user_name,
				LOWER(COALESCE(NULLIF(LTRIM(RTRIM(s.payment_method)), ''), N'cash')) AS payment_method,
				si.item_id,
				COALESCE(i.name, N'مادة غير معروفة') AS item_name,
				COALESCE(i.code, N'') AS item_code,
				COALESCE(un.name, N'وحدة') AS unit_name,
				CAST(COALESCE(si.quantity, 0) AS FLOAT) AS quantity,
				CAST(COALESCE(si.unit_price, 0) AS FLOAT) AS sold_unit_price,
				CAST(COALESCE(ip.sell_price, 0) AS FLOAT) AS approved_sell_price,
				CAST(CASE WHEN COALESCE(ip.cost_price, 0) > 0 THEN ip.cost_price ELSE COALESCE(ip.purchase_price, 0) END AS FLOAT) AS cost_price,
				CAST(COALESCE(si.discount, 0) AS FLOAT) AS discount,
				CAST(COALESCE(si.line_total, 0) AS FLOAT) AS line_total
			FROM dbo.casherSaleItems si
			INNER JOIN dbo.casherSales s ON s.id = si.sale_id
			LEFT JOIN dbo.Items i ON i.id = si.item_id
			LEFT JOIN dbo.item_packagings ip ON ip.id = si.packaging_id
			LEFT JOIN dbo.units un ON un.id = ip.unit_id
			LEFT JOIN dbo.Customers c ON c.id = s.customer_id
			LEFT JOIN dbo.users u ON u.id = s.created_by
			WHERE s.is_deleted = 0 ` + saleScope + `
			  AND si.is_deleted = 0
			  AND (@p1 = 'all' OR @p1 = 'sales')
			  AND CAST(s.invoice_date AS DATETIME2) >= @p2
			  AND CAST(s.invoice_date AS DATETIME2) <= @p3
			  AND (@p4 IS NULL OR s.created_by = @p4)
			  AND (@p5 IS NULL OR s.warehouse_id = @p5)
			ORDER BY s.invoice_date DESC, s.created_at DESC, si.id ASC
		`

		itemRows, err := db.QueryContext(r.Context(), itemQuery, entryTypeFilter, fromDate, toDate, userIDFilter, warehouseIDFilter, scopeUser(r))
		if err != nil {
			log.Printf("GetUserCashboxReportHandler itemQuery error: %T", err)
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "تعذر جلب تفاصيل مواد المبيعات",
			})
			return
		}
		defer itemRows.Close()

		allSaleItems := make([]CashboxSaleItemEntry, 0)
		alertCountBySaleID := make(map[uint]int)
		var totalPriceAlerts int

		for itemRows.Next() {
			var it CashboxSaleItemEntry
			var payMethod string
			if err := itemRows.Scan(
				&it.SaleID,
				&it.InvoiceNumber,
				&it.EntryDate,
				&it.EntryTime,
				&it.CustomerName,
				&it.UserName,
				&payMethod,
				&it.ItemID,
				&it.ItemName,
				&it.ItemCode,
				&it.UnitName,
				&it.Quantity,
				&it.SoldUnitPrice,
				&it.ApprovedSellPrice,
				&it.CostPrice,
				&it.Discount,
				&it.LineTotal,
			); err != nil {
				log.Printf("GetUserCashboxReportHandler itemRows scan error: %T", err)
				continue
			}

			isCash := payMethod == "cash" || payMethod == "نقد" || payMethod == "نقدي"
			if payMethodFilter == "cash" && !isCash {
				continue
			}
			if payMethodFilter == "non_cash" && isCash {
				continue
			}

			it.PriceDiff = it.SoldUnitPrice - it.ApprovedSellPrice
			absDiff := math.Abs(it.PriceDiff)

			it.AlertType = "none"
			if it.CostPrice > 0 && it.SoldUnitPrice < (it.CostPrice-priceThreshold) {
				it.AlertType = "below_cost"
				it.AlertMessage = "بيع بأقل من الكلفة المعتمدة"
			} else if it.ApprovedSellPrice > 0 && absDiff >= priceThreshold {
				if it.SoldUnitPrice < it.ApprovedSellPrice {
					it.AlertType = "lower_price"
					it.AlertMessage = "بيع بأقل من السعر المعتمد"
				} else {
					it.AlertType = "higher_price"
					it.AlertMessage = "بيع بأعلى من السعر المعتمد"
				}
			}

			if it.AlertType != "none" {
				totalPriceAlerts++
				alertCountBySaleID[it.SaleID]++
			}

			allSaleItems = append(allSaleItems, it)
		}

		// 2. جلب الكشف العام للفواتير وسندات القبض
		generalQuery := `
			WITH UnifiedCashbox AS (
				SELECT
					CAST(s.id AS BIGINT) AS sale_id_raw,
					N'sale' AS entry_type,
					N'فاتورة بيع' AS type_label,
					COALESCE(NULLIF(LTRIM(RTRIM(s.invoice_number)), ''), CONCAT(N'#', s.id)) AS reference_no,
					CONVERT(VARCHAR(10), s.invoice_date, 23) AS entry_date,
					CONVERT(VARCHAR(5), s.created_at, 108) AS entry_time,
					s.created_at AS sort_ts,
					COALESCE(NULLIF(LTRIM(RTRIM(c.name)), ''), N'زبون نقدي') AS customer_name,
					COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), NULLIF(LTRIM(RTRIM(u.username)), ''), N'غير محدد') AS user_name,
					COALESCE(NULLIF(LTRIM(RTRIM(w.name)), ''), N'—') AS warehouse_name,
					LOWER(COALESCE(NULLIF(LTRIM(RTRIM(s.payment_method)), ''), N'cash')) AS payment_method,
					CAST(COALESCE(s.subtotal, 0) AS FLOAT) AS subtotal,
					CAST(COALESCE(s.discount_total, 0) AS FLOAT) AS discount_total,
					CAST(COALESCE(s.total_amount, 0) AS FLOAT) AS total_amount,
					CAST(COALESCE(s.amount_received, 0) AS FLOAT) AS cash_in,
					CAST(COALESCE(s.outstanding_amount, 0) AS FLOAT) AS remaining_debt,
					COALESCE(s.notes, N'') AS notes
				FROM dbo.casherSales s
				LEFT JOIN dbo.Customers c ON c.id = s.customer_id
				LEFT JOIN dbo.users u ON u.id = s.created_by
				LEFT JOIN dbo.Warehouses w ON w.id = s.warehouse_id
				WHERE s.is_deleted = 0 ` + saleScope + `
				  AND (@p1 = 'all' OR @p1 = 'sales')
				  AND CAST(s.invoice_date AS DATETIME2) >= @p2
				  AND CAST(s.invoice_date AS DATETIME2) <= @p3
				  AND (@p4 IS NULL OR s.created_by = @p4)
				  AND (@p5 IS NULL OR s.warehouse_id = @p5)

				UNION ALL

				SELECT
					CAST(NULL AS BIGINT) AS sale_id_raw,
					N'voucher' AS entry_type,
					N'سند قبض' AS type_label,
					COALESCE(NULLIF(LTRIM(RTRIM(rv.voucher_number)), ''), CONCAT(N'#', rv.id)) AS reference_no,
					CONVERT(VARCHAR(10), rv.voucher_date, 23) AS entry_date,
					COALESCE(CONVERT(VARCHAR(5), rv.voucher_time, 108), CONVERT(VARCHAR(5), rv.created_at, 108)) AS entry_time,
					rv.created_at AS sort_ts,
					COALESCE(NULLIF(LTRIM(RTRIM(c.name)), ''), N'زبون') AS customer_name,
					COALESCE(NULLIF(LTRIM(RTRIM(rv.collected_by_name)), ''), NULLIF(LTRIM(RTRIM(u.full_name)), ''), NULLIF(LTRIM(RTRIM(u.username)), ''), N'غير محدد') AS user_name,
					N'—' AS warehouse_name,
					LOWER(COALESCE(NULLIF(LTRIM(RTRIM(rv.payment_method)), ''), N'cash')) AS payment_method,
					CAST(COALESCE(rv.received_amount, 0) AS FLOAT) AS subtotal,
					CAST(0 AS FLOAT) AS discount_total,
					CAST(COALESCE(rv.received_amount, 0) AS FLOAT) AS total_amount,
					CAST(COALESCE(rv.received_amount, 0) AS FLOAT) AS cash_in,
					CAST(COALESCE(rv.remaining_balance, 0) AS FLOAT) AS remaining_debt,
					COALESCE(rv.notes, N'') AS notes
				FROM dbo.receiptVouchers rv
				LEFT JOIN dbo.Customers c ON c.id = rv.customer_id
				LEFT JOIN dbo.users u ON u.id = rv.collected_by
				WHERE rv.is_cancelled = 0
				  AND (@p1 = 'all' OR @p1 = 'vouchers')
				  AND CAST(rv.voucher_date AS DATETIME2) >= @p2
				  AND CAST(rv.voucher_date AS DATETIME2) <= @p3
				  AND (@p4 IS NULL OR rv.collected_by = @p4)
				  AND (@p5 IS NULL)
			)
			SELECT
				sale_id_raw,
				entry_type,
				type_label,
				reference_no,
				entry_date,
				entry_time,
				customer_name,
				user_name,
				warehouse_name,
				payment_method,
				subtotal,
				discount_total,
				total_amount,
				cash_in,
				remaining_debt,
				notes
			FROM UnifiedCashbox
			ORDER BY entry_date DESC, sort_ts DESC
		`

		genRows, err := db.QueryContext(r.Context(), generalQuery, entryTypeFilter, fromDate, toDate, userIDFilter, warehouseIDFilter, scopeUser(r))
		if err != nil {
			log.Printf("GetUserCashboxReportHandler generalQuery error: %T", err)
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "تعذر جلب كشف الصندوق العام",
			})
			return
		}
		defer genRows.Close()

		allGeneral := make([]CashboxGeneralEntry, 0)
		var summary CashboxReportSummary
		summary.PriceAlertsCount = totalPriceAlerts
		summary.SoldItemsCount = len(allSaleItems)

		for genRows.Next() {
			var e CashboxGeneralEntry
			var rawSaleID sql.NullInt64

			if err := genRows.Scan(
				&rawSaleID,
				&e.EntryType,
				&e.TypeLabel,
				&e.ReferenceNo,
				&e.EntryDate,
				&e.EntryTime,
				&e.CustomerName,
				&e.UserName,
				&e.WarehouseName,
				&e.PaymentMethod,
				&e.Subtotal,
				&e.DiscountTotal,
				&e.TotalAmount,
				&e.CashIn,
				&e.RemainingDebt,
				&e.Notes,
			); err != nil {
				log.Printf("GetUserCashboxReportHandler genRows scan error: %T", err)
				continue
			}

			isCash := e.PaymentMethod == "cash" || e.PaymentMethod == "نقد" || e.PaymentMethod == "نقدي"
			if payMethodFilter == "cash" && !isCash {
				continue
			}
			if payMethodFilter == "non_cash" && isCash {
				continue
			}

			if rawSaleID.Valid && rawSaleID.Int64 > 0 {
				sid := uint(rawSaleID.Int64)
				e.SaleID = &sid
				cnt := alertCountBySaleID[sid]
				e.PriceAlertsCount = cnt
				e.HasPriceAlert = cnt > 0
			}
			e.HasDiscount = e.DiscountTotal >= priceThreshold
			e.HasRemainingDebt = e.RemainingDebt >= priceThreshold

			allGeneral = append(allGeneral, e)
			summary.TotalOperations++
			summary.TotalCashIn += e.CashIn

			if isCash {
				summary.CashOnlyTotal += e.CashIn
			} else {
				summary.OtherMethodsIn += e.CashIn
			}

			if e.EntryType == "sale" {
				summary.SalesCount++
				summary.SalesTotalValue += e.TotalAmount
				summary.SalesDiscountTotal += e.DiscountTotal
				summary.SalesCashIn += e.CashIn
				summary.SalesOutstanding += e.RemainingDebt
			} else if e.EntryType == "voucher" {
				summary.VouchersCount++
				summary.VouchersCashIn += e.CashIn
			}
		}

		filteredGeneral := make([]CashboxGeneralEntry, 0)
		for _, g := range allGeneral {
			if onlyAlerts && !g.HasPriceAlert && !g.HasDiscount && !g.HasRemainingDebt {
				continue
			}
			filteredGeneral = append(filteredGeneral, g)
		}

		filteredItems := make([]CashboxSaleItemEntry, 0)
		for _, it := range allSaleItems {
			if onlyAlerts && it.AlertType == "none" {
				continue
			}
			filteredItems = append(filteredItems, it)
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":         true,
			"from":            fromDate.Format("2006-01-02"),
			"to":              toDate.Format("2006-01-02"),
			"price_threshold": priceThreshold,
			"summary":         summary,
			"general_entries": filteredGeneral,
			"item_entries":    filteredItems,
		})
	}
}
