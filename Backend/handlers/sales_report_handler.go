package handlers

import (
	"database/sql"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type SalesGeneralRow struct {
	SaleID            int     `json:"sale_id"`
	InvoiceNo         string  `json:"invoice_no"`
	InvoiceDate       string  `json:"invoice_date"`
	CustomerID        int     `json:"customer_id"`
	CustomerName      string  `json:"customer_name"`
	CreatedBy         *int    `json:"created_by"`
	UserName          string  `json:"user_name"`
	PaymentMethod     string  `json:"payment_method"`
	Subtotal          float64 `json:"subtotal"`
	DiscountTotal     float64 `json:"discount_total"`
	TotalAmount       float64 `json:"total_amount"`
	AmountReceived    float64 `json:"amount_received"`
	OutstandingAmount float64 `json:"outstanding_amount"`
}

type SalesByItemRow struct {
	ItemID        int     `json:"item_id"`
	ItemCode      string  `json:"item_code"`
	ItemName      string  `json:"item_name"`
	InvoicesCount int     `json:"invoices_count"`
	TotalQty      float64 `json:"total_qty"`
	TotalSales    float64 `json:"total_sales"`
	AvgUnitPrice  float64 `json:"avg_unit_price"`
}

type SalesStagnantRow struct {
	ItemID         int     `json:"item_id"`
	ItemCode       string  `json:"item_code"`
	ItemName       string  `json:"item_name"`
	StockQty       float64 `json:"stock_qty"`
	LastSaleDate   *string `json:"last_sale_date"`
	DaysSinceSale  *int    `json:"days_since_sale"`
	StagnantStatus string  `json:"stagnant_status"`
}

type SalesFilterOption struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

// GetSalesReportHandler يخدم الكشف العام، الكشف حسب المواد، والركود السلعي
func GetSalesReportHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		mode := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("mode")))
		if mode == "" {
			mode = "general"
		}

		if mode == "users" || mode == "filters" {
			usersList := make([]SalesFilterOption, 0)
			userRows, err := db.QueryContext(r.Context(), `
				SELECT id, COALESCE(NULLIF(LTRIM(RTRIM(full_name)), ''), CONCAT(N'مستخدم #', id)) AS display_name
				FROM dbo.Users
				WHERE COALESCE(is_deleted, 0) = 0
				ORDER BY display_name ASC
			`)
			if err != nil {
				log.Printf("GetSalesReportHandler users error: %T", err)
				if mode == "users" {
					w.WriteHeader(http.StatusInternalServerError)
					_ = json.NewEncoder(w).Encode(map[string]interface{}{
						"success": false,
						"message": "تعذر جلب قائمة المستخدمين",
					})
					return
				}
			} else {
				defer userRows.Close()
				for userRows.Next() {
					var u SalesFilterOption
					if err := userRows.Scan(&u.ID, &u.Name); err == nil {
						usersList = append(usersList, u)
					}
				}
			}

			if mode == "users" {
				_ = json.NewEncoder(w).Encode(map[string]interface{}{
					"success": true,
					"users":   usersList,
				})
				return
			}

			customersList := make([]SalesFilterOption, 0)
			custRows, err := db.QueryContext(r.Context(), `
				SELECT id, COALESCE(NULLIF(LTRIM(RTRIM(name)), ''), CONCAT(N'زبون #', id)) AS display_name
				FROM dbo.Customers
				WHERE COALESCE(is_deleted, 0) = 0
				ORDER BY display_name ASC
			`)
			if err != nil {
				log.Printf("GetSalesReportHandler customers error: %T", err)
			} else {
				defer custRows.Close()
				for custRows.Next() {
					var c SalesFilterOption
					if err := custRows.Scan(&c.ID, &c.Name); err == nil {
						customersList = append(customersList, c)
					}
				}
			}

			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success":   true,
				"users":     usersList,
				"customers": customersList,
			})
			return
		}

		fromStr := strings.TrimSpace(r.URL.Query().Get("from"))
		toStr := strings.TrimSpace(r.URL.Query().Get("to"))

		now := time.Now()
		fromDate := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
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

		userIDStr := strings.TrimSpace(r.URL.Query().Get("user_id"))
		var userIDFilter *int
		if userIDStr != "" && userIDStr != "all" {
			if parsedUID, err := strconv.Atoi(userIDStr); err == nil && parsedUID > 0 {
				userIDFilter = &parsedUID
			}
		}

		customerIDStr := strings.TrimSpace(r.URL.Query().Get("customer_id"))
		var customerIDFilter *int
		if customerIDStr != "" && customerIDStr != "all" {
			if parsedCID, err := strconv.Atoi(customerIDStr); err == nil && parsedCID > 0 {
				customerIDFilter = &parsedCID
			}
		}

		switch mode {
		case "by_item":
			query := `
				SELECT
					si.item_id,
					COALESCE(i.code, '') AS item_code,
					COALESCE(i.name, CONCAT(N'مادة #', si.item_id)) AS item_name,
					COUNT(DISTINCT s.id) AS invoices_count,
					CAST(COALESCE(SUM(
						COALESCE(si.quantity, 0) * COALESCE(NULLIF(si.packaging_factor, 0), 1)
					), 0) AS FLOAT) AS total_qty,
					CAST(COALESCE(SUM(COALESCE(si.line_total, 0)), 0) AS FLOAT) AS total_sales
				FROM dbo.casherSaleItems si
				INNER JOIN dbo.casherSales s ON s.id = si.sale_id
				LEFT JOIN dbo.Items i ON i.id = si.item_id
				WHERE s.is_deleted = 0 ` + saleScope + `
				  AND si.is_deleted = 0
				  AND CAST(s.invoice_date AS DATETIME2) >= @p1
				  AND CAST(s.invoice_date AS DATETIME2) <= @p2
				  AND (@p3 IS NULL OR s.created_by = @p3)
				  AND (@p4 IS NULL OR COALESCE(s.customer_id, 1) = @p4)
				GROUP BY si.item_id, i.code, i.name
				ORDER BY total_sales DESC, total_qty DESC
			`

			rows, err := db.QueryContext(r.Context(), query, fromDate, toDate, userIDFilter, customerIDFilter, scopeUser(r))
			if err != nil {
				log.Printf("GetSalesReportHandler by_item error: %T", err)
				w.WriteHeader(http.StatusInternalServerError)
				_ = json.NewEncoder(w).Encode(map[string]interface{}{
					"success": false,
					"message": "تعذر جلب كشف المبيعات حسب المواد",
				})
				return
			}
			defer rows.Close()

			list := make([]SalesByItemRow, 0)
			var totalSales, totalQty float64
			for rows.Next() {
				var row SalesByItemRow
				if err := rows.Scan(
					&row.ItemID,
					&row.ItemCode,
					&row.ItemName,
					&row.InvoicesCount,
					&row.TotalQty,
					&row.TotalSales,
				); err != nil {
					log.Printf("GetSalesReportHandler by_item scan error: %T", err)
					continue
				}
				if row.TotalQty > 0 {
					row.AvgUnitPrice = row.TotalSales / row.TotalQty
				}
				totalSales += row.TotalSales
				totalQty += row.TotalQty
				list = append(list, row)
			}

			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": true,
				"mode":    "by_item",
				"from":    fromDate.Format("2006-01-02"),
				"to":      toDate.Format("2006-01-02"),
				"summary": map[string]interface{}{
					"items_count": len(list),
					"total_qty":   totalQty,
					"total_sales": totalSales,
				},
				"items": list,
			})

		case "stagnant":
			daysStr := strings.TrimSpace(r.URL.Query().Get("days"))
			stagnantDays := 30
			if parsedDays, err := strconv.Atoi(daysStr); err == nil && parsedDays > 0 {
				stagnantDays = parsedDays
			}

			query := `
				WITH LastSales AS (
					SELECT
						si.item_id,
						MAX(CAST(s.invoice_date AS DATETIME2)) AS last_sale_dt
					FROM dbo.casherSaleItems si
					INNER JOIN dbo.casherSales s ON s.id = si.sale_id
					WHERE s.is_deleted = 0 ` + saleScope + `
					  AND si.is_deleted = 0
					GROUP BY si.item_id
				),
				StockTotals AS (
					SELECT
						ws.item_id,
						CAST(COALESCE(SUM(ws.current_quantity), 0) AS FLOAT) AS stock_qty
					FROM dbo.WarehouseStocks ws WHERE (@scopeUser=0 OR EXISTS(SELECT 1 FROM UserWarehouses a WHERE a.warehouse_id=ws.warehouse_id AND a.user_id=@scopeUser))
					GROUP BY ws.item_id
				)
				SELECT
					i.id,
					COALESCE(i.code, '') AS item_code,
					i.name AS item_name,
					COALESCE(st.stock_qty, 0) AS stock_qty,
					CONVERT(VARCHAR(10), ls.last_sale_dt, 23) AS last_sale_date,
					CASE
						WHEN ls.last_sale_dt IS NULL THEN NULL
						ELSE DATEDIFF(DAY, ls.last_sale_dt, GETDATE())
					END AS days_since_sale
				FROM dbo.Items i
				LEFT JOIN LastSales ls ON ls.item_id = i.id
				LEFT JOIN StockTotals st ON st.item_id = i.id
				WHERE COALESCE(i.is_deleted, 0) = 0 AND (@scopeUser=0 OR EXISTS(SELECT 1 FROM UserWarehouses a WHERE a.warehouse_id=i.warehouse_id AND a.user_id=@scopeUser))
				  AND COALESCE(i.is_active, 1) = 1
				  AND (
					ls.last_sale_dt IS NULL
					OR DATEDIFF(DAY, ls.last_sale_dt, GETDATE()) >= @p1
				  )
				ORDER BY
					CASE WHEN ls.last_sale_dt IS NULL THEN 1 ELSE 0 END DESC,
					DATEDIFF(DAY, ls.last_sale_dt, GETDATE()) DESC,
					i.name ASC
			`

			rows, err := db.QueryContext(r.Context(), query, stagnantDays, scopeUser(r))
			if err != nil {
				log.Printf("GetSalesReportHandler stagnant error: %T", err)
				w.WriteHeader(http.StatusInternalServerError)
				_ = json.NewEncoder(w).Encode(map[string]interface{}{
					"success": false,
					"message": "تعذر جلب تقرير الركود السلعي",
				})
				return
			}
			defer rows.Close()

			list := make([]SalesStagnantRow, 0)
			var neverSoldCount int
			for rows.Next() {
				var row SalesStagnantRow
				var lastSale sql.NullString
				var daysSince sql.NullInt64
				if err := rows.Scan(
					&row.ItemID,
					&row.ItemCode,
					&row.ItemName,
					&row.StockQty,
					&lastSale,
					&daysSince,
				); err != nil {
					log.Printf("GetSalesReportHandler stagnant scan error: %T", err)
					continue
				}
				if lastSale.Valid {
					v := lastSale.String
					row.LastSaleDate = &v
				}
				if daysSince.Valid {
					d := int(daysSince.Int64)
					row.DaysSinceSale = &d
					row.StagnantStatus = "راكدة منذ " + strconv.Itoa(d) + " يوم"
				} else {
					neverSoldCount++
					row.StagnantStatus = "لم تُبع مطلقاً"
				}
				list = append(list, row)
			}

			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": true,
				"mode":    "stagnant",
				"days":    stagnantDays,
				"summary": map[string]interface{}{
					"stagnant_count":   len(list),
					"never_sold_count": neverSoldCount,
				},
				"items": list,
			})

		default: // general
			query := `
				SELECT
					s.id,
					COALESCE(NULLIF(LTRIM(RTRIM(s.invoice_number)), ''), CONCAT('#', s.id)) AS invoice_no,
					CONVERT(VARCHAR(10), s.invoice_date, 23) AS invoice_date,
					COALESCE(s.customer_id, 1) AS customer_id,
					COALESCE(c.name, N'زبون نقدي') AS customer_name,
					s.created_by,
					COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), N'غير محدد') AS user_name,
					COALESCE(s.payment_method, 'cash') AS payment_method,
					CAST(COALESCE(s.subtotal, 0) AS FLOAT) AS subtotal,
					CAST(COALESCE(s.discount_total, 0) AS FLOAT) AS discount_total,
					CAST(COALESCE(s.total_amount, 0) AS FLOAT) AS total_amount,
					CAST(COALESCE(s.amount_received, 0) AS FLOAT) AS amount_received,
					CAST(COALESCE(s.outstanding_amount, 0) AS FLOAT) AS outstanding_amount
				FROM dbo.casherSales s
				LEFT JOIN dbo.Customers c ON c.id = s.customer_id
				LEFT JOIN dbo.Users u ON u.id = s.created_by
				WHERE s.is_deleted = 0 ` + saleScope + `
				  AND CAST(s.invoice_date AS DATETIME2) >= @p1
				  AND CAST(s.invoice_date AS DATETIME2) <= @p2
				  AND (@p3 IS NULL OR s.created_by = @p3)
				  AND (@p4 IS NULL OR COALESCE(s.customer_id, 1) = @p4)
				ORDER BY s.invoice_date DESC, s.id DESC
			`

			rows, err := db.QueryContext(r.Context(), query, fromDate, toDate, userIDFilter, customerIDFilter, scopeUser(r))
			if err != nil {
				log.Printf("GetSalesReportHandler general error: %T", err)
				w.WriteHeader(http.StatusInternalServerError)
				_ = json.NewEncoder(w).Encode(map[string]interface{}{
					"success": false,
					"message": "تعذر جلب الكشف العام للمبيعات",
				})
				return
			}
			defer rows.Close()

			list := make([]SalesGeneralRow, 0)
			var totalSales, totalDiscount, totalReceived, totalOutstanding float64

			for rows.Next() {
				var row SalesGeneralRow
				var createdBy sql.NullInt64
				if err := rows.Scan(
					&row.SaleID,
					&row.InvoiceNo,
					&row.InvoiceDate,
					&row.CustomerID,
					&row.CustomerName,
					&createdBy,
					&row.UserName,
					&row.PaymentMethod,
					&row.Subtotal,
					&row.DiscountTotal,
					&row.TotalAmount,
					&row.AmountReceived,
					&row.OutstandingAmount,
				); err != nil {
					log.Printf("GetSalesReportHandler general scan error: %T", err)
					continue
				}
				if createdBy.Valid {
					uid := int(createdBy.Int64)
					row.CreatedBy = &uid
				}
				totalSales += row.TotalAmount
				totalDiscount += row.DiscountTotal
				totalReceived += row.AmountReceived
				totalOutstanding += row.OutstandingAmount
				list = append(list, row)
			}

			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": true,
				"mode":    "general",
				"from":    fromDate.Format("2006-01-02"),
				"to":      toDate.Format("2006-01-02"),
				"summary": map[string]interface{}{
					"invoices_count":    len(list),
					"total_sales":       totalSales,
					"total_discount":    totalDiscount,
					"total_received":    totalReceived,
					"total_outstanding": totalOutstanding,
				},
				"items": list,
			})
		}
	}
}
