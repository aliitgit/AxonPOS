package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type StatementAccountInfo struct {
	OpenedAt            string  `json:"openedAt"`
	OpeningBalance      float64 `json:"openingBalance"`
	OpeningBalanceNotes string  `json:"openingBalanceNotes,omitempty"`
	UpdatedOpeningAt    *string `json:"updatedOpeningAt,omitempty"`
	UpdatedOpeningNotes string  `json:"updatedOpeningNotes,omitempty"`
}

type StatementMovementItem struct {
	LineTotal float64 `json:"lineTotal"`
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Unit      string  `json:"unit"`
	Qty       float64 `json:"qty"`
	UnitPrice float64 `json:"unitPrice"`
}

type statementAmounts struct {
	Total float64 `json:"total"`
	Paid  float64 `json:"paid"`
}

type StatementMovement struct {
	InvoiceKey    string                  `json:"invoiceKey,omitempty"`
	FinalInvoice  *statementAmounts       `json:"finalInvoice,omitempty"`
	VoucherChange bool                    `json:"voucherChange,omitempty"`
	SaleID        int64                   `json:"saleId,omitempty"`
	ID            string                  `json:"id"`
	Type          string                  `json:"type"`
	TypeLabel     string                  `json:"typeLabel"`
	Reference     string                  `json:"reference"`
	Date          string                  `json:"date"`
	Time          string                  `json:"time"`
	PaymentType   string                  `json:"paymentType"`
	Debit         float64                 `json:"debit"`
	Credit        float64                 `json:"credit"`
	Delta         float64                 `json:"delta"`
	InvoiceTotal  float64                 `json:"invoiceTotal,omitempty"`
	PaidAmount    float64                 `json:"paidAmount,omitempty"`
	Notes         string                  `json:"notes"`
	Items         []StatementMovementItem `json:"items"`
	sortKey       string
}

type CustomerStatementResponse struct {
	AccountInfo StatementAccountInfo `json:"accountInfo"`
	Movements   []StatementMovement  `json:"movements"`
}

// GetCustomerStatement: كشف الحساب مبني بالكامل على دفتر الحسابات (customerLedger) = مصدر الحقيقة الوحيد.
// كل قيد: delta = debit - credit ، ومجموع الـ delta = الرصيد الحالي بالضبط (لا إعادة حساب من رأس الفاتورة).
// ملاحظة: لا نفلتر بالتاريخ هنا؛ الواجهة تحسب الرصيد التراكمي من أول قيد ثم تفلتر العرض.
func GetCustomerStatement(db *sql.DB, customerIDStr string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		fail := func(status int, msg string) {
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": msg})
		}

		customerID, err := strconv.ParseInt(strings.TrimSpace(customerIDStr), 10, 64)
		if err != nil || customerID <= 0 {
			fail(http.StatusBadRequest, "معرف الزبون غير صالح")
			return
		}

		var customerName string
		var custCreated sql.NullTime
		err = db.QueryRowContext(r.Context(), `
			SELECT COALESCE(name, ''), created_at
			FROM dbo.Customers
			WHERE id = @p1 AND COALESCE(is_deleted, 0) = 0`, customerID).Scan(&customerName, &custCreated)
		if err == sql.ErrNoRows {
			fail(http.StatusNotFound, "الزبون غير موجود")
			return
		}
		if err != nil {
			fmt.Println("GetCustomerStatement customer error:", fmt.Sprintf("%T", err))
			fail(http.StatusInternalServerError, "تعذر جلب بيانات الزبون")
			return
		}

		// بيانات الحساب
		var openingBalance float64
		var openingDateRaw, accCreatedRaw sql.NullTime
		accErr := db.QueryRowContext(r.Context(), `
			SELECT COALESCE(opening_balance, 0), opening_date, created_at
			FROM dbo.customerAccounts
			WHERE customer_id = @p1`, customerID).Scan(&openingBalance, &openingDateRaw, &accCreatedRaw)
		if accErr != nil && accErr != sql.ErrNoRows {
			fmt.Println("GetCustomerStatement account error:", fmt.Sprintf("%T", accErr))
			fail(http.StatusInternalServerError, "تعذر جلب حساب الزبون")
			return
		}

		openedDate, _ := stmtDateTime(openingDateRaw)
		if openedDate == "" {
			openedDate, _ = stmtDateTime(accCreatedRaw)
		}
		if openedDate == "" {
			openedDate, _ = stmtDateTime(custCreated)
		}
		if openedDate == "" {
			openedDate = time.Now().Format("2006-01-02")
		}

		accountInfo := StatementAccountInfo{
			OpenedAt:            openedDate,
			OpeningBalance:      openingBalance,
			OpeningBalanceNotes: "رصيد افتتاحي عند فتح الحساب",
		}

		movements := make([]StatementMovement, 0)
		if accErr == sql.ErrNoRows {
			_ = json.NewEncoder(w).Encode(CustomerStatementResponse{AccountInfo: accountInfo, Movements: movements})
			return
		}

		rows, err := db.QueryContext(r.Context(), `
			SELECT l.id, UPPER(COALESCE(l.entry_type, '')), CASE WHEN s.is_deleted=0 AND s.customer_id=l.customer_id THEN l.sale_id END,
			       COALESCE(l.invoice_number, ''), l.entry_date, l.created_at,
			       COALESCE(l.debit, 0), COALESCE(l.credit, 0), l.balance_before,
			       COALESCE(l.notes, ''), COALESCE(s.payment_method, 'cash'),
			       l.sale_id,
			       CASE WHEN s.is_deleted=0 AND s.customer_id=l.customer_id THEN COALESCE(s.total_amount,0) ELSE 0 END,
			       CASE WHEN s.is_deleted=0 AND s.customer_id=l.customer_id THEN COALESCE(s.amount_received,0) ELSE 0 END
			FROM dbo.customerLedger l
			LEFT JOIN dbo.casherSales s ON s.id = l.sale_id
			WHERE l.customer_id = @p1 AND (l.sale_id IS NULL OR (s.id IS NOT NULL `+saleScope+`))
			ORDER BY l.id ASC`, customerID, scopeUser(r))
		if err != nil {
			fmt.Println("GetCustomerStatement ledger query error:", fmt.Sprintf("%T", err))
			fail(http.StatusInternalServerError, "تعذر جلب قيود الحساب")
			return
		}

		type ledgerRow struct {
			ID            int64
			Type          string
			SaleID        sql.NullInt64
			Invoice       string
			EntryDate     sql.NullTime
			CreatedAt     sql.NullTime
			Debit, Credit float64
			Before        float64
			Notes         string
			PayMethod     string
			DocumentID    sql.NullInt64
			Amounts       statementAmounts
		}
		var list []ledgerRow
		// Group even cancelled or transferred invoices without exposing their sale IDs.
		firstEntry := make(map[int64]int64)
		lastEntry := make(map[int64]int64)
		for rows.Next() {
			var lr ledgerRow
			if err := rows.Scan(&lr.ID, &lr.Type, &lr.SaleID, &lr.Invoice, &lr.EntryDate, &lr.CreatedAt,
				&lr.Debit, &lr.Credit, &lr.Before, &lr.Notes, &lr.PayMethod,
				&lr.DocumentID, &lr.Amounts.Total, &lr.Amounts.Paid); err != nil {
				rows.Close()
				fmt.Println("GetCustomerStatement ledger scan error:", fmt.Sprintf("%T", err))
				fail(http.StatusInternalServerError, "خطأ أثناء قراءة قيود الحساب")
				return
			}
			if lr.DocumentID.Valid {
				key := lr.DocumentID.Int64
				if _, ok := firstEntry[key]; !ok {
					firstEntry[key] = lr.ID
				}
				lastEntry[key] = lr.ID
			}
			list = append(list, lr)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			fail(http.StatusInternalServerError, "خطأ أثناء قراءة قيود الحساب")
			return
		}
		rows.Close()

		const eps = moneyEpsilon

		// حماية: إن لم يوجد قيد OPENING وكان أول قيد يبدأ من رصيد ≠ 0 نُظهر رصيداً افتتاحياً ضمنياً
		hasOpening := false
		for _, lr := range list {
			if lr.Type == "OPENING" {
				hasOpening = true
				break
			}
		}
		if !hasOpening && len(list) > 0 && (list[0].Before > eps || list[0].Before < -eps) {
			d, t := stmtDateTime(list[0].EntryDate)
			movements = append(movements, StatementMovement{
				ID: fmt.Sprintf("open-%d", customerID), Type: "opening", TypeLabel: "رصيد سابق / افتتاحي",
				Reference: fmt.Sprintf("ACC-%d", customerID), Date: d, Time: t, PaymentType: "افتتاحي",
				Delta: list[0].Before, Notes: "رصيد قبل أول قيد في الدفتر", Items: []StatementMovementItem{},
			})
		}

		for _, lr := range list {
			d, t := stmtDateTime(lr.CreatedAt)
			if entryDay, _ := stmtDateTime(lr.EntryDate); entryDay != "" {
				d = entryDay
			}
			if t == "" {
				t = "00:00"
			}
			delta := lr.Debit - lr.Credit
			ref := firstNonEmpty(lr.Invoice, fmt.Sprintf("#%d", lr.ID))
			note := lr.Notes

			m := StatementMovement{
				ID: fmt.Sprintf("ldg-%d", lr.ID), Reference: ref, Date: d, Time: t,
				Debit: lr.Debit, Credit: lr.Credit, Delta: round4(delta), Items: []StatementMovementItem{}, PaymentType: lr.Type,
			}

			if lr.DocumentID.Valid {
				key := lr.DocumentID.Int64
				m.InvoiceKey = fmt.Sprintf("ldg-%d", firstEntry[key])
				// Edits record a balance change, which alone cannot split total and paid.
				if lr.ID == lastEntry[key] {
					m.FinalInvoice = &lr.Amounts
				}
			}
			if lr.SaleID.Valid && (grant(r, "VIEW_POS") || grant(r, "VIEW_SALES_LIST") || grant(r, "EDIT_SALE")) {
				m.SaleID = lr.SaleID.Int64
			}
			switch lr.Type {
			case "OPENING":
				m.Type, m.TypeLabel, m.PaymentType = "opening", "فتح الحساب / رصيد افتتاحي", "افتتاحي"
				m.Reference = fmt.Sprintf("ACC-%d", customerID)
				note = firstNonEmpty(note, fmt.Sprintf("رصيد افتتاحي لحساب (%s)", customerName))
			case "SALE":
				m.InvoiceTotal, m.PaidAmount = lr.Debit, lr.Credit
				switch {
				case delta > eps && lr.Credit > eps:
					m.Type, m.TypeLabel, m.PaymentType = "invoice_partial", "فاتورة مبيعات (جزئي / آجل)", "جزئي"
				case delta > eps:
					m.Type, m.TypeLabel, m.PaymentType = "invoice_credit", "فاتورة مبيعات (آجل)", "آجل"
				case delta < -eps:
					m.Type, m.TypeLabel, m.PaymentType = "invoice_cash", "فاتورة مبيعات (مع تسديد من الرصيد)", mapPaymentMethod(lr.PayMethod)
				default:
					m.Type, m.TypeLabel, m.PaymentType = "invoice_cash", "فاتورة مبيعات (نقد)", mapPaymentMethod(lr.PayMethod)
				}
				if lr.SaleID.Valid {
					items, e := fetchCasherSaleItems(r.Context(), db, lr.SaleID.Int64)
					if e != nil {
						fail(500, "تعذر تحميل تفاصيل الفاتورة")
						return
					}
					m.Items = items
				}
				note = firstNonEmpty(note, fmt.Sprintf("الإجمالي %g — الواصل %g — الأثر على الرصيد %g", lr.Debit, lr.Credit, delta))
			case "SALE_EDIT":
				m.Type, m.TypeLabel = "opening_adjustment", "تعديل فاتورة"
			case "SALE_DELETE":
				m.Type, m.TypeLabel = "opening_adjustment", "حذف فاتورة"
			case "PAYMENT":
				m.Type, m.TypeLabel, m.PaidAmount = "payment", "سند قبض", lr.Credit
			default:
				m.VoucherChange = lr.Type == "ADJUSTMENT" && !lr.DocumentID.Valid && lr.Invoice != ""
				m.Type, m.TypeLabel = "opening_adjustment", "تعديل رصيد"
			}
			m.Notes = firstNonEmpty(note, m.TypeLabel)
			movements = append(movements, m)
		}

		_ = json.NewEncoder(w).Encode(CustomerStatementResponse{AccountInfo: accountInfo, Movements: movements})
	}
}

// تاريخ/وقت كما هو مخزن في قاعدة البيانات (بدون تحويل منطقة زمنية)
func stmtDateTime(nt sql.NullTime) (string, string) {
	if !nt.Valid {
		return "", ""
	}
	return nt.Time.Format("2006-01-02"), nt.Time.Format("15:04")
}

func fetchCasherSaleItems(ctx context.Context, db *sql.DB, saleID int64) ([]StatementMovementItem, error) {
	rows, err := db.QueryContext(ctx, `
		SELECT
			CAST(si.id AS NVARCHAR(50)),
			COALESCE(i.name, 'مادة'),
			COALESCE(u.name, 'وحدة'),
			COALESCE(si.quantity, 0),
			COALESCE(si.unit_price, 0),si.line_total
		FROM casherSaleItems si
		LEFT JOIN items i ON i.id = si.item_id
		LEFT JOIN item_packagings ip ON ip.id = si.packaging_id
		LEFT JOIN units u ON u.id = ip.unit_id
		WHERE si.sale_id = @p1
		  AND COALESCE(si.is_deleted, 0) = 0
		ORDER BY si.id ASC
	`, saleID)
	if err != nil {
		return []StatementMovementItem{}, err
	}
	defer rows.Close()

	list := make([]StatementMovementItem, 0)
	for rows.Next() {
		var item StatementMovementItem
		if err := rows.Scan(&item.ID, &item.Name, &item.Unit, &item.Qty, &item.UnitPrice, &item.LineTotal); err != nil {
			return nil, err
		}
		list = append(list, item)
	}
	return list, nil
}

func mapPaymentMethod(method string) string {
	switch strings.ToLower(strings.TrimSpace(method)) {
	case "cash", "نقد", "نقدي":
		return "نقدي"
	case "credit", "آجل", "اجل":
		return "آجل"
	case "partial", "جزئي":
		return "جزئي"
	default:
		if strings.TrimSpace(method) == "" {
			return "نقدي"
		}
		return method
	}
}

func splitDateTime(nt sql.NullTime) (string, string) {
	if !nt.Valid {
		return "", ""
	}
	t := nt.Time.Local()
	return t.Format("2006-01-02"), t.Format("15:04")
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
