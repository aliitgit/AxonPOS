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

type ProfitReportItem struct {
	SaleID       int       `json:"sale_id"`
	InvoiceNo    string    `json:"invoice_no"`
	InvoiceDate  string    `json:"invoice_date"`
	CreatedAt    time.Time `json:"created_at"`
	CustomerID   int       `json:"customer_id"`
	CustomerName string    `json:"customer_name"`
	CreatedBy    *int      `json:"created_by"`
	FullName     string    `json:"full_name"`
	Subtotal     float64   `json:"subtotal"`
	Discount     float64   `json:"discount"`
	TotalSales   float64   `json:"total_sales"`
	TotalCost    float64   `json:"total_cost"`
	NetProfit    float64   `json:"net_profit"`
	MarginPct    float64   `json:"margin_pct"`
}

type ProfitReportSummary struct {
	TotalSales      float64 `json:"total_sales"`
	TotalCost       float64 `json:"total_cost"`
	NetProfit       float64 `json:"net_profit"`
	MarginPct       float64 `json:"margin_pct"`
	InvoicesCount   int     `json:"invoices_count"`
	ProfitableCount int     `json:"profitable_count"`
	LossCount       int     `json:"loss_count"`
}

type ProfitFilterOption struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

// GetProfitReportHandler يحسب ملخص وتفاصيل الأرباح من casherSales و casherSaleItems مع دعم الفلترة بالزبون والمستخدم
func GetProfitReportHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		meta := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("meta")))
		mode := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("mode")))
		if meta == "filters" || mode == "filters" {
			customers := make([]ProfitFilterOption, 0)
			custRows, err := db.QueryContext(r.Context(), `
				SELECT id, COALESCE(NULLIF(LTRIM(RTRIM(name)), ''), CONCAT(N'زبون #', id)) AS display_name
				FROM dbo.Customers
				WHERE COALESCE(is_deleted, 0) = 0
				ORDER BY display_name ASC
			`)
			if err != nil {
				log.Printf("GetProfitReportHandler customers error: %T", err)
			} else {
				defer custRows.Close()
				for custRows.Next() {
					var c ProfitFilterOption
					if err := custRows.Scan(&c.ID, &c.Name); err == nil {
						customers = append(customers, c)
					}
				}
			}

			users := make([]ProfitFilterOption, 0)
			userRows, err := db.QueryContext(r.Context(), `
				SELECT id, COALESCE(NULLIF(LTRIM(RTRIM(full_name)), ''), NULLIF(LTRIM(RTRIM(username)), ''), CONCAT(N'مستخدم #', id)) AS display_name
				FROM dbo.Users
				WHERE COALESCE(is_deleted, 0) = 0
				ORDER BY display_name ASC
			`)
			if err != nil {
				log.Printf("GetProfitReportHandler users error: %T", err)
			} else {
				defer userRows.Close()
				for userRows.Next() {
					var u ProfitFilterOption
					if err := userRows.Scan(&u.ID, &u.Name); err == nil {
						users = append(users, u)
					}
				}
			}

			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success":   true,
				"customers": customers,
				"users":     users,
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

		customerIDStr := strings.TrimSpace(r.URL.Query().Get("customer_id"))
		var customerIDFilter *int
		if customerIDStr != "" && customerIDStr != "all" {
			if parsedCID, err := strconv.Atoi(customerIDStr); err == nil && parsedCID > 0 {
				customerIDFilter = &parsedCID
			}
		}

		userIDStr := strings.TrimSpace(r.URL.Query().Get("user_id"))
		var userIDFilter *int
		if userIDStr != "" && userIDStr != "all" {
			if parsedUID, err := strconv.Atoi(userIDStr); err == nil && parsedUID > 0 {
				userIDFilter = &parsedUID
			}
		}

		query := `
			SELECT
				s.id,
				COALESCE(NULLIF(LTRIM(RTRIM(s.invoice_number)), ''), CONCAT('#', s.id)) AS invoice_no,
				CONVERT(VARCHAR(10), s.invoice_date, 23) AS invoice_date,
				s.created_at,
				COALESCE(s.customer_id, 1) AS customer_id,
				COALESCE(c.name, N'زبون نقدي') AS customer_name,
				s.created_by,
				COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), NULLIF(LTRIM(RTRIM(u.username)), ''), N'غير محدد') AS full_name,
				CAST(COALESCE(s.subtotal, 0) AS FLOAT) AS subtotal,
				CAST(COALESCE(s.discount_total, 0) AS FLOAT) AS discount,
				CAST(COALESCE(s.total_amount, 0) AS FLOAT) AS total_sales,
				CAST(COALESCE(SUM(
					CASE
						WHEN si.id IS NULL OR si.is_deleted = 1 THEN 0
						WHEN si.unit_cost_at_sale IS NOT NULL THEN si.unit_cost_at_sale * si.quantity
						ELSE
							COALESCE(NULLIF(ip.cost_price, 0), ip.purchase_price, 0)
							* (
								COALESCE(si.quantity, 0)
								* COALESCE(NULLIF(si.packaging_factor, 0), 1)
								/ COALESCE(NULLIF(ip.factor, 0), COALESCE(NULLIF(si.packaging_factor, 0), 1))
							)
					END
				), 0) AS FLOAT) AS total_cost
			FROM dbo.casherSales s
			LEFT JOIN dbo.Customers c ON c.id = s.customer_id
			LEFT JOIN dbo.Users u ON u.id = s.created_by
			LEFT JOIN dbo.casherSaleItems si ON si.sale_id = s.id AND si.is_deleted = 0
			LEFT JOIN dbo.item_packagings ip ON ip.id = si.packaging_id
			WHERE s.is_deleted = 0 ` + saleScope + `
			  AND CAST(s.invoice_date AS DATETIME2) >= @p1
			  AND CAST(s.invoice_date AS DATETIME2) <= @p2
			  AND (@p3 IS NULL OR COALESCE(s.customer_id, 1) = @p3)
			  AND (@p4 IS NULL OR s.created_by = @p4)
			GROUP BY
				s.id,
				s.invoice_number,
				s.invoice_date,
				s.created_at,
				s.customer_id,
				c.name,
				s.created_by,
				u.full_name,
				u.username,
				s.subtotal,
				s.discount_total,
				s.total_amount
			ORDER BY s.invoice_date DESC, s.id DESC
		`

		rows, err := db.QueryContext(r.Context(), query, fromDate, toDate, customerIDFilter, userIDFilter, scopeUser(r))
		if err != nil {
			log.Printf("GetProfitReportHandler query error: %T", err)
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "تعذر احتساب كشف الأرباح من قاعدة البيانات",
			})
			return
		}
		defer rows.Close()

		items := make([]ProfitReportItem, 0)
		var summary ProfitReportSummary

		for rows.Next() {
			var it ProfitReportItem
			var createdBy sql.NullInt64
			if err := rows.Scan(
				&it.SaleID,
				&it.InvoiceNo,
				&it.InvoiceDate,
				&it.CreatedAt,
				&it.CustomerID,
				&it.CustomerName,
				&createdBy,
				&it.FullName,
				&it.Subtotal,
				&it.Discount,
				&it.TotalSales,
				&it.TotalCost,
			); err != nil {
				log.Printf("GetProfitReportHandler scan error: %T", err)
				continue
			}
			if createdBy.Valid {
				uid := int(createdBy.Int64)
				it.CreatedBy = &uid
			}

			it.NetProfit = it.TotalSales - it.TotalCost
			if math.Abs(it.TotalSales) > 1e-9 {
				it.MarginPct = (it.NetProfit / it.TotalSales) * 100
			}

			items = append(items, it)

			summary.TotalSales += it.TotalSales
			summary.TotalCost += it.TotalCost
			summary.InvoicesCount++
			if it.NetProfit >= 0 {
				summary.ProfitableCount++
			} else {
				summary.LossCount++
			}
		}

		summary.NetProfit = summary.TotalSales - summary.TotalCost
		if math.Abs(summary.TotalSales) > 1e-9 {
			summary.MarginPct = (summary.NetProfit / summary.TotalSales) * 100
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"from":    fromDate.Format("2006-01-02"),
			"to":      toDate.Format("2006-01-02"),
			"summary": summary,
			"items":   items,
		})
	}
}
