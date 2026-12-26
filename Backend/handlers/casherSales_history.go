package handlers

import (
	"database/sql"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"
)

// ملاحظة: التواريخ تُرجع كنص بتوقيت قاعدة البيانات كما هو (بدون تحويل منطقة زمنية)
// حتى لا يتغير الوقت المعروض في الواجهة.
func naiveDate(t sql.NullTime) string {
	if !t.Valid {
		return ""
	}
	return t.Time.Format("2006-01-02")
}

func naiveDateTime(t sql.NullTime) string {
	if !t.Valid {
		return ""
	}
	return t.Time.Format("2006-01-02T15:04:05")
}

func saleJSONError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": msg})
}

type saleSummary struct {
	ID                int64   `json:"id"`
	InvoiceNumber     string  `json:"invoice_number"`
	InvoiceDate       string  `json:"invoice_date"`
	CreatedAt         string  `json:"created_at"`
	WarehouseID       int     `json:"warehouse_id"`
	CustomerID        *int    `json:"customer_id"`
	PaymentMethod     string  `json:"payment_method"`
	Subtotal          float64 `json:"subtotal"`
	DiscountTotal     float64 `json:"discount_total"`
	TotalAmount       float64 `json:"total_amount"`
	AmountReceived    float64 `json:"amount_received"`
	OutstandingAmount float64 `json:"outstanding_amount"`
	ItemsCount        int     `json:"items_count"`
}

const saleSelectBase = `
	SELECT s.id, s.invoice_number, s.invoice_date, s.created_at, s.warehouse_id, s.customer_id,
	       s.payment_method, ISNULL(s.subtotal,0), ISNULL(s.discount_total,0), ISNULL(s.total_amount,0),
	       ISNULL(s.amount_received,0), ISNULL(s.outstanding_amount,0),
	       (SELECT COUNT(*) FROM casherSaleItems si WHERE si.sale_id = s.id AND si.is_deleted = 0)
	FROM casherSales s
	WHERE s.is_deleted = 0`

func scanSaleSummary(sc rowScanner) (saleSummary, error) {
	var s saleSummary
	var invDate, createdAt sql.NullTime
	var customerID sql.NullInt64
	var payment sql.NullString
	var warehouseID sql.NullInt64
	if err := sc.Scan(&s.ID, &s.InvoiceNumber, &invDate, &createdAt, &warehouseID, &customerID,
		&payment, &s.Subtotal, &s.DiscountTotal, &s.TotalAmount, &s.AmountReceived, &s.OutstandingAmount, &s.ItemsCount); err != nil {
		return s, err
	}
	s.InvoiceDate = naiveDate(invDate)
	s.CreatedAt = naiveDateTime(createdAt)
	s.PaymentMethod = payment.String
	if warehouseID.Valid {
		s.WarehouseID = int(warehouseID.Int64)
	}
	if customerID.Valid {
		id := int(customerID.Int64)
		s.CustomerID = &id
	}
	return s, nil
}

// GetSalesHandler: قائمة فواتير الكاشير الأحدث أولاً مع ترقيم (limit/offset)، ضمن مخازن المستخدم فقط.
// GET ?limit=20&offset=0
func GetSalesHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		if limit <= 0 || limit > 100 {
			limit = 20
		}
		offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
		if offset < 0 {
			offset = 0
		}

		roleID, _ := r.Context().Value("role_id").(int)
		warehouseIDs, _ := r.Context().Value("warehouse_ids").([]int)

		query := saleSelectBase + saleScope
		var args []interface{}
		if roleID != 1 {
			if len(warehouseIDs) == 0 {
				w.Header().Set("Content-Type", "application/json")
				json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "sales": []saleSummary{}, "has_more": false})
				return
			}
			ph := make([]string, len(warehouseIDs))
			for i, id := range warehouseIDs {
				ph[i] = "@p" + strconv.Itoa(i+1)
				args = append(args, id)
			}
			query += ` AND s.warehouse_id IN (` + strings.Join(ph, ",") + `)`
		}
		n := len(args)
		query += ` ORDER BY s.created_at DESC, s.id DESC OFFSET @p` + strconv.Itoa(n+1) + ` ROWS FETCH NEXT @p` + strconv.Itoa(n+2) + ` ROWS ONLY`
		args = append(args, offset, limit+1, scopeUser(r)) // نجلب واحداً زائداً لمعرفة هل توجد فواتير أقدم

		rows, err := db.QueryContext(r.Context(), query, args...)
		if err != nil {
			log.Printf("GetSales query error: %T", err)
			saleJSONError(w, http.StatusInternalServerError, "فشل جلب الفواتير")
			return
		}
		defer rows.Close()

		sales := []saleSummary{}
		for rows.Next() {
			s, err := scanSaleSummary(rows)
			if err != nil {
				log.Printf("GetSales scan error: %T", err)
				saleJSONError(w, http.StatusInternalServerError, "خطأ أثناء قراءة الفواتير")
				return
			}
			sales = append(sales, s)
		}

		hasMore := len(sales) > limit
		if hasMore {
			sales = sales[:limit]
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "sales": sales, "has_more": hasMore})
	}
}

type saleLine struct {
	ID          int64   `json:"id"`
	ItemID      int     `json:"item_id"`
	ItemName    string  `json:"item_name"`
	PackagingID int     `json:"packaging_id"`
	UnitName    string  `json:"unit_name"`
	Factor      float64 `json:"factor"`
	Quantity    float64 `json:"quantity"`
	UnitPrice   float64 `json:"unit_price"`
	Discount    float64 `json:"discount"`
	LineTotal   float64 `json:"line_total"`
	Notes       string  `json:"notes"`
	IsDeleted   bool    `json:"is_deleted"`
}

// GetSaleByIdHandler: تفاصيل فاتورة واحدة مع موادها (للعرض فقط).
// يقبل ?id=123 أو آخر جزء من المسار /api/sales/123
func GetSaleByIdHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idStr := r.URL.Query().Get("id")
		if idStr == "" {
			parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
			idStr = parts[len(parts)-1]
		}
		saleID, err := strconv.ParseInt(idStr, 10, 64)
		if err != nil || saleID <= 0 {
			saleJSONError(w, http.StatusBadRequest, "معرف الفاتورة غير صالح")
			return
		}

		sale, err := scanSaleSummary(db.QueryRowContext(r.Context(), saleSelectBase+saleScope+` AND s.id = @p1`, saleID, scopeUser(r)))
		if err == sql.ErrNoRows {
			saleJSONError(w, http.StatusNotFound, "الفاتورة غير موجودة")
			return
		} else if err != nil {
			log.Printf("GetSaleById error: %T", err)
			saleJSONError(w, http.StatusInternalServerError, "فشل جلب الفاتورة")
			return
		}

		// صلاحية المخزن
		roleID, _ := r.Context().Value("role_id").(int)
		if roleID != 1 {
			warehouseIDs, _ := r.Context().Value("warehouse_ids").([]int)
			allowed := false
			for _, id := range warehouseIDs {
				if id == sale.WarehouseID {
					allowed = true
					break
				}
			}
			if !allowed {
				saleJSONError(w, http.StatusForbidden, "لا تملك صلاحية عرض هذه الفاتورة")
				return
			}
		}

		rows, err := db.QueryContext(r.Context(), `
			SELECT si.id, si.item_id, ISNULL(i.name, N''), si.packaging_id, ISNULL(u.name, N''), ISNULL(NULLIF(si.packaging_factor, 0), ISNULL(p.factor, 1)),
			       si.quantity, si.unit_price, ISNULL(si.discount,0), si.line_total, si.notes,
			       CAST(ISNULL(i.is_deleted, 0) AS BIT) AS item_is_deleted
			FROM casherSaleItems si
			LEFT JOIN items i ON i.id = si.item_id
			LEFT JOIN item_packagings p ON p.id = si.packaging_id
			LEFT JOIN Units u ON u.id = p.unit_id
			WHERE si.sale_id = @p1 AND si.is_deleted = 0
			ORDER BY si.id`, saleID)
		if err != nil {
			log.Printf("GetSaleById items error: %T", err)
			saleJSONError(w, http.StatusInternalServerError, "فشل جلب مواد الفاتورة")
			return
		}
		defer rows.Close()

		lines := []saleLine{}
		for rows.Next() {
			var l saleLine
			var notes sql.NullString
			if err := rows.Scan(&l.ID, &l.ItemID, &l.ItemName, &l.PackagingID, &l.UnitName, &l.Factor,
				&l.Quantity, &l.UnitPrice, &l.Discount, &l.LineTotal, &notes, &l.IsDeleted); err != nil {
				log.Printf("GetSaleById items scan error: %T", err)
				continue
			}
			l.Notes = notes.String
			lines = append(lines, l)
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"sale": map[string]interface{}{
				"id":                 sale.ID,
				"invoice_number":     sale.InvoiceNumber,
				"invoice_date":       sale.InvoiceDate,
				"created_at":         sale.CreatedAt,
				"warehouse_id":       sale.WarehouseID,
				"customer_id":        sale.CustomerID,
				"payment_method":     sale.PaymentMethod,
				"subtotal":           sale.Subtotal,
				"discount_total":     sale.DiscountTotal,
				"total_amount":       sale.TotalAmount,
				"amount_received":    sale.AmountReceived,
				"outstanding_amount": sale.OutstandingAmount,
				"items":              lines,
			},
		})
	}
}
