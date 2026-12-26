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

type DebtCustomerRow struct {
	CustomerID       int     `json:"customer_id"`
	CustomerName     string  `json:"customer_name"`
	Phone            string  `json:"phone"`
	IsPermanent      bool    `json:"is_permanent"`
	InvoicesCount    int     `json:"invoices_count"`
	VouchersCount    int     `json:"vouchers_count"`
	TotalOrders      float64 `json:"total_orders"`
	TotalReceived    float64 `json:"total_received"`
	TotalDebt        float64 `json:"total_debt"`
	CollectionPct    float64 `json:"collection_pct"`
	LastInvoiceDate  *string `json:"last_invoice_date"`
	LastReceiptDate  *string `json:"last_receipt_date"`
	DaysSinceLastAct *int    `json:"days_since_last_activity"`
	StatusLabel      string  `json:"status_label"`
}

type DebtLedgerEntry struct {
	EntryType   string  `json:"entry_type"` // "invoice" | "receipt"
	ReferenceNo string  `json:"reference_no"`
	EntryDate   string  `json:"entry_date"`
	UserName    string  `json:"user_name"`
	Notes       string  `json:"notes"`
	Amount      float64 `json:"amount"`
	PaidAmount  float64 `json:"paid_amount"`
	Balance     float64 `json:"balance"`
}

type DebtReportSummary struct {
	CustomersCount int     `json:"customers_count"`
	DebtorsCount   int     `json:"debtors_count"`
	TotalOrders    float64 `json:"total_orders"`
	TotalReceived  float64 `json:"total_received"`
	TotalDebt      float64 `json:"total_debt"`
	CollectionPct  float64 `json:"collection_pct"`
}

// GetDebtReportHandler يعرض كشف المديونية للزبائن مع الطلب الكلي، سندات القبض، والرصيد الدقيق لكل زبون
func GetDebtReportHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		mode := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("mode")))
		if mode == "filters" {
			customers := make([]ProfitFilterOption, 0)
			cRows, err := db.QueryContext(r.Context(), `
				SELECT id, COALESCE(NULLIF(LTRIM(RTRIM(name)), ''), CONCAT(N'زبون #', id)) AS display_name
				FROM dbo.Customers
				WHERE COALESCE(is_deleted, 0) = 0 AND id > 1
				ORDER BY display_name ASC
			`)
			if err == nil {
				defer cRows.Close()
				for cRows.Next() {
					var opt ProfitFilterOption
					if cRows.Scan(&opt.ID, &opt.Name) == nil {
						customers = append(customers, opt)
					}
				}
			}

			users := make([]ProfitFilterOption, 0)
			uRows, err := db.QueryContext(r.Context(), `
				SELECT id, COALESCE(NULLIF(LTRIM(RTRIM(full_name)), ''), NULLIF(LTRIM(RTRIM(username)), ''), CONCAT(N'مستخدم #', id)) AS display_name
				FROM dbo.users
				WHERE COALESCE(is_deleted, 0) = 0
				ORDER BY display_name ASC
			`)
			if err == nil {
				defer uRows.Close()
				for uRows.Next() {
					var opt ProfitFilterOption
					if uRows.Scan(&opt.ID, &opt.Name) == nil {
						users = append(users, opt)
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

		allTime := strings.TrimSpace(r.URL.Query().Get("all_time")) == "1" || strings.TrimSpace(r.URL.Query().Get("all_time")) == "true"
		fromStr := strings.TrimSpace(r.URL.Query().Get("from"))
		toStr := strings.TrimSpace(r.URL.Query().Get("to"))
		statusFilter := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("status")))
		if statusFilter == "" {
			statusFilter = "debtors" // 'all' | 'debtors' | 'settled' | 'overdue'
		}

		var minDebtFilter float64
		if minDebtStr := strings.TrimSpace(r.URL.Query().Get("min_debt")); minDebtStr != "" {
			if parsedMin, err := strconv.ParseFloat(minDebtStr, 64); err == nil && parsedMin > 0 {
				minDebtFilter = parsedMin
			}
		}

		var customerIDFilter *int
		if cidStr := strings.TrimSpace(r.URL.Query().Get("customer_id")); cidStr != "" && cidStr != "all" {
			if cid, err := strconv.Atoi(cidStr); err == nil && cid > 1 {
				customerIDFilter = &cid
			}
		}

		var userIDFilter *int
		if uidStr := strings.TrimSpace(r.URL.Query().Get("user_id")); uidStr != "" && uidStr != "all" {
			if uid, err := strconv.Atoi(uidStr); err == nil && uid > 0 {
				userIDFilter = &uid
			}
		}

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

		allTimeFlag := 0
		if allTime {
			allTimeFlag = 1
		}

		// كشف تفصيلي لزبون محدد: يجمع الفواتير وسندات القبض
		if mode == "customer_ledger" && customerIDFilter != nil {
			ledger := make([]DebtLedgerEntry, 0)

			invQuery := `
				SELECT
					COALESCE(NULLIF(LTRIM(RTRIM(s.invoice_number)), ''), CONCAT('#', s.id)) AS ref_no,
					CONVERT(VARCHAR(10), s.invoice_date, 23) AS entry_date,
					COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), NULLIF(LTRIM(RTRIM(u.username)), ''), N'غير محدد') AS user_name,
					COALESCE(s.notes, N'') AS notes,
					CAST(COALESCE(s.total_amount, 0) AS FLOAT) AS amount,
					CAST(COALESCE(s.amount_received, 0) AS FLOAT) AS paid_amount,
					CAST(CASE
						WHEN COALESCE(s.outstanding_amount, 0) > 0 THEN COALESCE(s.outstanding_amount, 0)
						WHEN (COALESCE(s.total_amount, 0) - COALESCE(s.amount_received, 0)) > 0 THEN (COALESCE(s.total_amount, 0) - COALESCE(s.amount_received, 0))
						ELSE 0
					END AS FLOAT) AS balance
				FROM dbo.casherSales s
				LEFT JOIN dbo.users u ON u.id = s.created_by
				WHERE s.is_deleted = 0 ` + saleScope + `
				  AND s.customer_id = @p1
				  AND (@p2 = 1 OR (CAST(s.invoice_date AS DATETIME2) >= @p3 AND CAST(s.invoice_date AS DATETIME2) <= @p4))
				  AND (@p5 IS NULL OR s.created_by = @p5)
				ORDER BY s.invoice_date DESC, s.id DESC
			`
			invRows, err := db.QueryContext(r.Context(), invQuery, *customerIDFilter, allTimeFlag, fromDate, toDate, userIDFilter, scopeUser(r))
			if err != nil {
				log.Printf("GetDebtReportHandler invoices ledger error: %T", err)
				w.WriteHeader(http.StatusInternalServerError)
				_ = json.NewEncoder(w).Encode(map[string]interface{}{
					"success": false,
					"message": "تعذر جلب فواتير الزبون",
				})
				return
			}
			defer invRows.Close()

			for invRows.Next() {
				var e DebtLedgerEntry
				e.EntryType = "invoice"
				if err := invRows.Scan(
					&e.ReferenceNo,
					&e.EntryDate,
					&e.UserName,
					&e.Notes,
					&e.Amount,
					&e.PaidAmount,
					&e.Balance,
				); err == nil {
					ledger = append(ledger, e)
				}
			}

			recQuery := `
				SELECT
					CONCAT(N'سند قبض #', rv.voucher_number) AS ref_no,
					CONVERT(VARCHAR(10), rv.voucher_date, 23) AS entry_date,
					COALESCE(NULLIF(LTRIM(RTRIM(rv.collected_by_name)), ''), NULLIF(LTRIM(RTRIM(u.full_name)), ''), NULLIF(LTRIM(RTRIM(u.username)), ''), N'غير محدد') AS user_name,
					COALESCE(rv.notes, N'') AS notes,
					CAST(COALESCE(rv.received_amount, 0) AS FLOAT) AS paid_amount,
					CAST(COALESCE(rv.remaining_balance, 0) AS FLOAT) AS balance
				FROM dbo.receiptVouchers rv
				LEFT JOIN dbo.users u ON u.id = rv.collected_by
				WHERE rv.is_cancelled = 0
				  AND rv.customer_id = @p1
				  AND (@p2 = 1 OR (CAST(rv.voucher_date AS DATETIME2) >= @p3 AND CAST(rv.voucher_date AS DATETIME2) <= @p4))
				  AND (@p5 IS NULL OR rv.collected_by = @p5)
				ORDER BY rv.voucher_date DESC, rv.id DESC
			`
			recRows, err := db.QueryContext(r.Context(), recQuery, *customerIDFilter, allTimeFlag, fromDate, toDate, userIDFilter)
			if err == nil {
				defer recRows.Close()
				for recRows.Next() {
					var e DebtLedgerEntry
					e.EntryType = "receipt"
					if err := recRows.Scan(
						&e.ReferenceNo,
						&e.EntryDate,
						&e.UserName,
						&e.Notes,
						&e.PaidAmount,
						&e.Balance,
					); err == nil {
						ledger = append(ledger, e)
					}
				}
			}

			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": true,
				"ledger":  ledger,
			})
			return
		}

		query := `
			WITH SalesAgg AS (
				SELECT
					s.customer_id,
					COUNT(*) AS invoices_count,
					CAST(COALESCE(SUM(s.total_amount), 0) AS FLOAT) AS total_orders,
					COALESCE(SUM(s.amount_received), 0) AS sales_received,
					MAX(CAST(s.invoice_date AS DATETIME2)) AS last_invoice_dt
				FROM dbo.casherSales s
				WHERE s.is_deleted = 0 ` + saleScope + `
				  AND s.customer_id > 1
				  AND (@p1 = 1 OR (CAST(s.invoice_date AS DATETIME2) >= @p2 AND CAST(s.invoice_date AS DATETIME2) <= @p3))
				  AND (@p4 IS NULL OR s.customer_id = @p4)
				  AND (@p5 IS NULL OR s.created_by = @p5)
				GROUP BY s.customer_id
			),
			VouchersAgg AS (
				SELECT
					rv.customer_id,
					COUNT(*) AS vouchers_count,
					CAST(COALESCE(SUM(rv.received_amount), 0) AS FLOAT) AS vouchers_received,
					MAX(CAST(rv.voucher_date AS DATETIME2)) AS last_receipt_dt
				FROM dbo.receiptVouchers rv
				WHERE rv.is_cancelled = 0
				  AND rv.customer_id > 1
				  AND (@p1 = 1 OR (CAST(rv.voucher_date AS DATETIME2) >= @p2 AND CAST(rv.voucher_date AS DATETIME2) <= @p3))
				  AND (@p4 IS NULL OR rv.customer_id = @p4)
				  AND (@p5 IS NULL OR rv.collected_by = @p5)
				GROUP BY rv.customer_id
			),
			AccountBalance AS (
				SELECT
					ca.customer_id,
					CAST(COALESCE(ca.current_balance, 0) AS FLOAT) AS account_balance
				FROM dbo.customerAccounts ca
				WHERE ca.is_active = 1
			)
			SELECT
				c.id AS customer_id,
				COALESCE(NULLIF(LTRIM(RTRIM(c.name)), ''), CONCAT(N'زبون #', c.id)) AS customer_name,
				COALESCE(c.phone, N'') AS phone,
				CAST(COALESCE(c.is_permanent, 0) AS BIT) AS is_permanent,
				COALESCE(sa.invoices_count, 0) AS invoices_count,
				COALESCE(va.vouchers_count, 0) AS vouchers_count,
				COALESCE(sa.total_orders, 0) AS total_orders,
				COALESCE(sa.sales_received, 0) + COALESCE(va.vouchers_received, 0) AS total_received,
				CAST(CASE
					WHEN COALESCE(c.is_permanent, 0) = 1 AND ab.account_balance IS NOT NULL THEN
						CASE WHEN ab.account_balance > 0 THEN ab.account_balance ELSE 0 END
					ELSE
						CASE WHEN (COALESCE(sa.total_orders, 0) - COALESCE(sa.sales_received, 0) - COALESCE(va.vouchers_received, 0)) > 0
						     THEN (COALESCE(sa.total_orders, 0) - COALESCE(sa.sales_received, 0) - COALESCE(va.vouchers_received, 0))
						     ELSE 0 END
				END AS FLOAT) AS total_debt,
				CONVERT(VARCHAR(10), sa.last_invoice_dt, 23) AS last_invoice_date,
				CONVERT(VARCHAR(10), va.last_receipt_dt, 23) AS last_receipt_date,
				CASE
					WHEN sa.last_invoice_dt IS NULL THEN NULL
					ELSE DATEDIFF(DAY, sa.last_invoice_dt, GETDATE())
				END AS days_since_last_activity
			FROM dbo.Customers c
			LEFT JOIN SalesAgg sa ON sa.customer_id = c.id
			LEFT JOIN VouchersAgg va ON va.customer_id = c.id
			LEFT JOIN AccountBalance ab ON ab.customer_id = c.id
			WHERE COALESCE(c.is_deleted, 0) = 0
			  AND c.id > 1
			  AND (@p4 IS NULL OR c.id = @p4)
			  AND (
				COALESCE(sa.invoices_count, 0) > 0
				OR COALESCE(va.vouchers_count, 0) > 0
				OR COALESCE(ab.account_balance, 0) > 0
			  )
			ORDER BY total_debt DESC, total_orders DESC, c.name ASC
		`

		rows, err := db.QueryContext(r.Context(), query, allTimeFlag, fromDate, toDate, customerIDFilter, userIDFilter, scopeUser(r))
		if err != nil {
			log.Printf("GetDebtReportHandler query error: %T", err)
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "تعذر جلب كشف المديونية من قاعدة البيانات",
			})
			return
		}
		defer rows.Close()

		list := make([]DebtCustomerRow, 0)
		var summary DebtReportSummary

		for rows.Next() {
			var row DebtCustomerRow
			var lastInv, lastRec sql.NullString
			var daysSince sql.NullInt64

			if err := rows.Scan(
				&row.CustomerID,
				&row.CustomerName,
				&row.Phone,
				&row.IsPermanent,
				&row.InvoicesCount,
				&row.VouchersCount,
				&row.TotalOrders,
				&row.TotalReceived,
				&row.TotalDebt,
				&lastInv,
				&lastRec,
				&daysSince,
			); err != nil {
				log.Printf("GetDebtReportHandler scan error: %T", err)
				continue
			}

			if lastInv.Valid {
				v := lastInv.String
				row.LastInvoiceDate = &v
			}
			if lastRec.Valid {
				v := lastRec.String
				row.LastReceiptDate = &v
			}
			if daysSince.Valid {
				d := int(daysSince.Int64)
				row.DaysSinceLastAct = &d
			}

			if row.TotalOrders > 0 {
				row.CollectionPct = (row.TotalReceived / row.TotalOrders) * 100
				if row.CollectionPct > 100 {
					row.CollectionPct = 100
				}
			}

			isOverdue := row.TotalDebt > 0 && row.DaysSinceLastAct != nil && *row.DaysSinceLastAct >= 30
			if row.TotalDebt > 0 {
				if isOverdue {
					row.StatusLabel = "دين متأخر (+30 يوم)"
				} else {
					row.StatusLabel = "مدين"
				}
			} else {
				row.StatusLabel = "مسدد"
			}

			if minDebtFilter > 0 && row.TotalDebt < minDebtFilter {
				continue
			}

			switch statusFilter {
			case "debtors":
				if row.TotalDebt <= 0 {
					continue
				}
			case "settled":
				if row.TotalDebt > 0 {
					continue
				}
			case "overdue":
				if !isOverdue {
					continue
				}
			}

			list = append(list, row)

			summary.CustomersCount++
			if row.TotalDebt > 0 {
				summary.DebtorsCount++
			}
			summary.TotalOrders += row.TotalOrders
			summary.TotalReceived += row.TotalReceived
			summary.TotalDebt += row.TotalDebt
		}

		if summary.TotalOrders > 0 {
			summary.CollectionPct = (summary.TotalReceived / summary.TotalOrders) * 100
			if summary.CollectionPct > 100 {
				summary.CollectionPct = 100
			}
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":  true,
			"all_time": allTime,
			"from":     fromDate.Format("2006-01-02"),
			"to":       toDate.Format("2006-01-02"),
			"summary":  summary,
			"items":    list,
		})
	}
}
