package handlers

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type CreateSalesListRequest struct {
	InvoiceNumber      string            `json:"invoice_number"`
	InvoiceDate        string            `json:"invoice_date"`
	WarehouseID        int               `json:"warehouse_id"`
	CustomerID         *int              `json:"customer_id"`
	CustomerName       string            `json:"customer_name"`
	CustomerPhone      string            `json:"customer_phone"`
	CustomerAddress    string            `json:"customer_address"`
	PrepStatus         string            `json:"prep_status"`
	ConvertToPermanent bool              `json:"convert_to_permanent,omitempty"`
	PaymentMethod      string            `json:"payment_method"`
	Subtotal           float64           `json:"subtotal"`
	DiscountTotal      float64           `json:"discount_total"`
	TotalAmount        float64           `json:"total_amount"`
	AmountReceived     float64           `json:"amount_received"`
	OutstandingAmount  float64           `json:"outstanding_amount"`
	Notes              *string           `json:"notes"`
	Items              []SaleItemRequest `json:"items"`
}

func buildSalesListNotes(req CreateSalesListRequest) *string {
	parts := []string{"[SALES_LIST]"}
	if p := strings.TrimSpace(req.PrepStatus); p != "" {
		parts = append(parts, "حالة التجهيز: "+p)
	}
	if n := strings.TrimSpace(req.CustomerName); n != "" {
		parts = append(parts, "الزبون: "+n)
	}
	if ph := strings.TrimSpace(req.CustomerPhone); ph != "" {
		parts = append(parts, "الهاتف: "+ph)
	}
	if addr := strings.TrimSpace(req.CustomerAddress); addr != "" {
		parts = append(parts, "العنوان: "+addr)
	}
	if req.Notes != nil && strings.TrimSpace(*req.Notes) != "" {
		parts = append(parts, "ملاحظات: "+strings.TrimSpace(*req.Notes))
	}
	joined := strings.Join(parts, " | ")
	return &joined
}

// CreateSalesListHandler: POST /api/sales/lists
func CreateSalesListHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		fail := func(status int, msg string) {
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": msg})
		}

		if r.Method != http.MethodPost {
			fail(http.StatusMethodNotAllowed, "طريقة الطلب غير مدعومة")
			return
		}

		var req CreateSalesListRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			fail(http.StatusBadRequest, "بيانات قائمة البيع غير صالحة")
			return
		}

		if len(req.Items) == 0 {
			fail(http.StatusBadRequest, "قائمة البيع فارغة ولا تحتوي على مواد.")
			return
		}
		// استبدل شرط if req.WarehouseID <= 0 بهذا:
		for idx, itemReq := range req.Items {
			whID := itemReq.WarehouseID
			if whID <= 0 {
				whID = req.WarehouseID
			}
			if whID <= 0 {
				fail(http.StatusBadRequest, fmt.Sprintf("المخزن غير محدد للمادة في السطر رقم %d.", idx+1))
				return
			}
		}

		var headerWarehouseID interface{} = nil
		if req.WarehouseID > 0 {
			headerWarehouseID = req.WarehouseID
		}
		if req.TotalAmount < 0 || req.AmountReceived < 0 || req.DiscountTotal < 0 {
			fail(http.StatusBadRequest, "المبالغ والخصومات يجب ألا تكون سالبة.")
			return
		}

		parsedDate, err := time.Parse("2006-01-02", req.InvoiceDate)
		if err != nil {
			if req.InvoiceDate != "" {
				fail(400, "تاريخ الفاتورة غير صالح")
				return
			}
			parsedDate = time.Now()
		}

		var cashierID *int
		if userID := r.Context().Value("user_id"); userID != nil {
			if id, ok := userID.(int); ok {
				cashierID = &id
			}
		}

		tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
		if err != nil {
			fail(http.StatusInternalServerError, "تعذر بدء معاملة حفظ قائمة البيع.")
			return
		}
		defer tx.Rollback()
		if !reserve(w, r, tx) {
			return
		}

		if !checkSale(w, r, tx, req.Items, req.WarehouseID, req.DiscountTotal, req.AmountReceived) {
			return
		}
		subtotal, total, valid := calculateSale(req.Items, req.DiscountTotal, true)
		if !valid || math.Abs(req.TotalAmount-total) > 0.011 || math.Abs(req.Subtotal-subtotal) > 0.011 {
			fail(400, "إجمالي الفاتورة لا يطابق حساب الأسطر")
			return
		}
		req.Subtotal, req.TotalAmount = subtotal, total
		req.PaymentMethod = slmPaymentMethod(total, req.AmountReceived)

		// 1. توليد أو التحقق من رقم القائمة
		invoiceNumber := strings.TrimSpace(req.InvoiceNumber)
		if invoiceNumber == "" {
			var nextNum int64
			err = tx.QueryRow(`
				SELECT ISNULL(MAX(TRY_CAST(invoice_number AS BIGINT)), 0) + 1
				FROM casherSales WITH (UPDLOCK, HOLDLOCK)
			`).Scan(&nextNum)
			if err != nil {
				log.Printf("CreateSalesList: next invoice number error: %T", err)
				fail(http.StatusInternalServerError, "فشل توليد رقم القائمة التسلسلي.")
				return
			}
			invoiceNumber = strconv.FormatInt(nextNum, 10)
		}

		if !fits(invoiceNumber, 50) {
			fail(http.StatusBadRequest, "رقم القائمة يجب ألا يتجاوز 50 حرفاً.")
			return
		}

		var duplicateCount int
		if err = tx.QueryRow(`
			SELECT COUNT(*) FROM casherSales WITH (UPDLOCK, HOLDLOCK)
			WHERE invoice_number = @p1 AND is_deleted = 0`, invoiceNumber).Scan(&duplicateCount); err != nil {
			fail(http.StatusInternalServerError, "تعذر التحقق من رقم القائمة.")
			return
		}
		if duplicateCount > 0 {
			fail(http.StatusConflict, fmt.Sprintf("رقم القائمة %s مستخدم مسبقاً.", invoiceNumber))
			return
		}

		// 2. التحقق من أهلية الزبون (نقدي / آجل / جزئي)
		netTotal := math.Max(0, req.TotalAmount)
		received := math.Max(0, req.AmountReceived)
		outstanding := math.Max(0, netTotal-received)

		permCustomer, err := resolvePermanentCustomer(tx, req.CustomerID, req.ConvertToPermanent, parsedDate)
		if err != nil {
			if err == sql.ErrNoRows {
				fail(http.StatusBadRequest, "الزبون المحدد غير موجود.")
				return
			}
			log.Printf("CreateSalesList: resolve customer error: %T", err)
			fail(http.StatusInternalServerError, "فشل التحقق من حساب الزبون.")
			return
		}

		if permCustomer == nil && outstanding > moneyEpsilon {
			fail(http.StatusBadRequest, "لا يمكن تسجيل مبلغ متبقٍ (آجل أو جزئي) لزبون غير دائم.")
			return
		}

		effectiveReceived := received
		if permCustomer == nil && received > netTotal {
			effectiveReceived = netTotal
		}

		notesToSave := buildSalesListNotes(req)

		var saleID int64
		err = tx.QueryRow(`
			INSERT INTO casherSales (
				invoice_number, invoice_date, warehouse_id, customer_id, payment_method,
				subtotal, discount_total, total_amount, amount_received, outstanding_amount,
				notes, created_by, created_at, is_deleted
			) OUTPUT INSERTED.id
			VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10, @p11, @p12, GETDATE(), 0)`,
			invoiceNumber,
			parsedDate,
			headerWarehouseID,
			req.CustomerID,
			getOrDefault(req.PaymentMethod, "cash"),
			req.Subtotal,
			req.DiscountTotal,
			netTotal,
			effectiveReceived,
			outstanding,
			notesToSave,
			cashierID,
		).Scan(&saleID)
		if err != nil {
			fail(500, "تعذر حفظ رأس قائمة البيع")
			return
		}

		// 4. حفظ مواد القائمة وخصم المخزون وتسجيل حركة المخزن
		for _, itemReq := range req.Items {
			if itemReq.ItemID == 0 || itemReq.PackagingID == 0 || itemReq.Quantity <= 0 {
				fail(http.StatusBadRequest, "تأكد من صحة المادة والتعبئة والكمية في القائمة.")
				return
			}
			warehouseID := itemReq.WarehouseID
			if warehouseID == 0 {
				warehouseID = req.WarehouseID
			}

			var factor float64
			err = tx.QueryRow(
				`SELECT factor FROM item_packagings WHERE id = @p1 AND item_id = @p2`,
				itemReq.PackagingID, itemReq.ItemID,
			).Scan(&factor)
			if err == sql.ErrNoRows {
				fail(http.StatusBadRequest, fmt.Sprintf("التعبئة غير موجودة للمادة ذات المعرف: %d", itemReq.ItemID))
				return
			} else if err != nil {
				fail(http.StatusInternalServerError, "فشل جلب معامل التعبئة.")
				return
			}
			if factor <= 0 {
				fail(400, "معامل التعبئة غير صالح")
				return
			}

			baseQuantityChange := round4(itemReq.Quantity * factor)
			lineTotal := itemReq.LineTotal

			_, err = tx.Exec(`
				INSERT INTO casherSaleItems (
					sale_id, item_id, packaging_id, quantity, unit_price, discount,
					line_total, notes, is_deleted, packaging_factor, unit_cost_at_sale
				) VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, 0, @p9, (SELECT COALESCE(NULLIF(cost_price,0),purchase_price,0) FROM dbo.item_packagings WHERE id=@p3 AND item_id=@p2))`,
				saleID, itemReq.ItemID, itemReq.PackagingID, itemReq.Quantity,
				itemReq.UnitPrice, itemReq.Discount, lineTotal, itemReq.Notes, factor,
			)
			if err != nil {
				fail(http.StatusInternalServerError, "فشل حفظ مواد قائمة البيع.")
				return
			}

			var newBalance float64
			err = tx.QueryRow(`
	UPDATE WarehouseStocks
	SET current_quantity = current_quantity - @p1, updated_at = GETDATE()
	OUTPUT INSERTED.current_quantity
	WHERE warehouse_id = @p2 AND item_id = @p3`,
				baseQuantityChange, warehouseID, itemReq.ItemID,
			).Scan(&newBalance)
			if err == sql.ErrNoRows {
				fail(http.StatusBadRequest, fmt.Sprintf("المادة غير مرتبطة بهذا المخزن: %d", itemReq.ItemID))
				return
			} else if err != nil {
				fail(http.StatusInternalServerError, "فشل تحديث رصيد المخزن.")
				return
			}

			_, err = tx.Exec(`
				INSERT INTO StockMovements (
					warehouse_id, item_id, packaging_id, movement_type, quantity_change,
					balance_after, reference_id, notes, created_by, created_at
				) VALUES (@p1, @p2, @p3, 'SALE', @p4, @p5, @p6, @p7, @p8, GETDATE())`,
				warehouseID, itemReq.ItemID, itemReq.PackagingID, -baseQuantityChange, newBalance,
				saleID, fmt.Sprintf("قائمة بيع رقم: %s", invoiceNumber), cashierID,
			)
			if err != nil {
				fail(http.StatusInternalServerError, "فشل تسجيل حركة المخزن.")
				return
			}
		}

		// 5. تسجيل الأثر في دفتر حساب الزبون الدائمي
		var newCustomerBalance *float64
		if permCustomer != nil {
			sid := saleID
			note := fmt.Sprintf("قائمة بيع رقم %s", invoiceNumber)
			if strings.TrimSpace(req.CustomerName) != "" {
				note += " - " + strings.TrimSpace(req.CustomerName)
			}
			if err := appendLedgerEntry(
				tx,
				permCustomer,
				parsedDate,
				"SALE",
				&sid,
				invoiceNumber,
				netTotal,
				received,
				note,
				cashierID,
			); err != nil {
				log.Printf("CreateSalesList: ledger error: %T", err)
				fail(http.StatusInternalServerError, "فشل تسجيل الحركة في دفتر حساب الزبون.")
				return
			}
			bal := permCustomer.Balance
			newCustomerBalance = &bal
		}

		if err := tx.Commit(); err != nil {
			log.Printf("CreateSalesList: commit error: %T", err)
			fail(http.StatusInternalServerError, "فشل اعتماد حفظ قائمة البيع.")
			return
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":              true,
			"message":              "تم حفظ قائمة البيع وتحديث المخزون والحساب بنجاح.",
			"sale_id":              saleID,
			"invoice_number":       invoiceNumber,
			"new_customer_balance": newCustomerBalance,
		})
	}
}

// GetPreviousCustomerOrderHandler: GET /api/sales/previous-order?customer_id=... or ?sale_id=...
func GetPreviousCustomerOrderHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		if r.Method != http.MethodGet {
			saleJSONError(w, http.StatusMethodNotAllowed, "طريقة الطلب غير مدعومة")
			return
		}

		custIDStr := strings.TrimSpace(r.URL.Query().Get("customer_id"))
		custName := strings.TrimSpace(r.URL.Query().Get("customer_name"))
		custPhone := strings.TrimSpace(r.URL.Query().Get("customer_phone"))

		var saleID int64
		var invNum string
		var notes sql.NullString
		var lookupErr error
		switch {
		case strings.TrimSpace(r.URL.Query().Get("sale_id")) != "":
			// Read a specific historical sale, never silently substitute another order.
			id, err := strconv.ParseInt(strings.TrimSpace(r.URL.Query().Get("sale_id")), 10, 64)
			if err != nil || id <= 0 {
				saleJSONError(w, http.StatusBadRequest, "معرف القائمة غير صالح")
				return
			}
			lookupErr = db.QueryRowContext(r.Context(), `SELECT s.id, s.invoice_number, s.notes
                FROM dbo.casherSales s WHERE s.id = @p1 AND s.is_deleted = 0 `+saleScope+` `, id, scopeUser(r)).Scan(&saleID, &invNum, &notes)
		case custIDStr != "":
			cid, err := strconv.Atoi(custIDStr)
			if err != nil || cid <= 0 {
				saleJSONError(w, http.StatusBadRequest, "معرف الزبون غير صالح")
				return
			}
			lookupErr = db.QueryRowContext(r.Context(), `SELECT TOP 1 s.id, s.invoice_number, s.notes
                FROM dbo.casherSales s WHERE s.is_deleted = 0 `+saleScope+`  AND s.customer_id = @p1
                ORDER BY s.created_at DESC, s.id DESC`, cid, scopeUser(r)).Scan(&saleID, &invNum, &notes)
		case custPhone != "" || custName != "":
			// Match the complete phone/name field, not arbitrary substrings in notes.
			lookupErr = db.QueryRowContext(r.Context(), `SELECT TOP 1 s.id, s.invoice_number, s.notes
                FROM dbo.casherSales s LEFT JOIN dbo.Customers c ON c.id = s.customer_id
                WHERE s.is_deleted = 0 `+saleScope+`  AND (
                    (@p1 <> N'' AND (LTRIM(RTRIM(COALESCE(c.phone, N''))) = @p1
                        OR CHARINDEX(N' | الهاتف: ' + @p1 + N' | ', COALESCE(s.notes, N'') + N' | ') > 0))
                    OR (@p1 = N'' AND @p2 <> N'' AND (LTRIM(RTRIM(COALESCE(c.name, N''))) = @p2
                        OR CHARINDEX(N' | الزبون: ' + @p2 + N' | ', COALESCE(s.notes, N'') + N' | ') > 0))
                ) ORDER BY s.created_at DESC, s.id DESC`, custPhone, custName, scopeUser(r)).Scan(&saleID, &invNum, &notes)
		default:
			lookupErr = sql.ErrNoRows
		}
		if lookupErr != nil && lookupErr != sql.ErrNoRows {
			log.Printf("GetPreviousCustomerOrder lookup: %T", lookupErr)
			saleJSONError(w, http.StatusInternalServerError, "فشل البحث عن القائمة")
			return
		}
		found := lookupErr == nil

		if !found {
			if r.URL.Query().Get("sale_id") != "" {
				saleJSONError(w, http.StatusNotFound, "القائمة غير موجودة")
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": true,
				"items":   []map[string]interface{}{},
			})
			return
		}

		rows, err := db.QueryContext(r.Context(), `
			SELECT si.item_id, COALESCE(i.name, ''), si.packaging_id, COALESCE(u.name, 'وحدة'),
			       si.quantity, si.unit_price, COALESCE(si.discount, 0)
			FROM dbo.casherSaleItems si
			LEFT JOIN dbo.items i ON i.id = si.item_id
			LEFT JOIN dbo.item_packagings p ON p.id = si.packaging_id
			LEFT JOIN dbo.Units u ON u.id = p.unit_id
			WHERE si.sale_id = @p1 AND si.is_deleted = 0
			ORDER BY si.id ASC`, saleID)
		if err != nil {
			saleJSONError(w, http.StatusInternalServerError, "فشل جلب مواد الطلب السابق")
			return
		}
		defer rows.Close()

		items := make([]map[string]interface{}, 0)
		for rows.Next() {
			var itemID, pkgID int
			var itemName, unitName string
			var qty, price, disc float64
			if err := rows.Scan(&itemID, &itemName, &pkgID, &unitName, &qty, &price, &disc); err == nil {
				items = append(items, map[string]interface{}{
					"item_id":      itemID,
					"item_name":    itemName,
					"packaging_id": pkgID,
					"unit_name":    unitName,
					"quantity":     qty,
					"unit_price":   price,
					"discount":     disc,
				})
			} else {
				saleJSONError(w, http.StatusInternalServerError, "فشل قراءة مواد القائمة")
				return
			}
		}
		if err := rows.Err(); err != nil {
			saleJSONError(w, http.StatusInternalServerError, "فشل قراءة مواد القائمة")
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":        true,
			"sale_id":        saleID,
			"invoice_number": invNum,
			"notes":          notes.String,
			"items":          items,
		})
	}
}

// salesListNoteField reads the tagged metadata written by buildSalesListNotes.
func salesListNoteField(notes, label string) string {
	for _, part := range strings.Split(notes, " | ") {
		if strings.HasPrefix(part, "ملاحظات: ") {
			break
		}
		if strings.HasPrefix(part, label+": ") {
			return strings.TrimSpace(strings.TrimPrefix(part, label+": "))
		}
	}
	return ""
}

// GetUnifiedSalesHistoryHandler: GET /api/sales/history?include_pos=1
func GetUnifiedSalesHistoryHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		if r.Method != http.MethodGet {
			saleJSONError(w, http.StatusMethodNotAllowed, "طريقة الطلب غير مدعومة")
			return
		}

		includePOS := r.URL.Query().Get("include_pos") != "0"

		query := `
			SELECT TOP 150
				s.id,
				s.invoice_number,
				CONVERT(VARCHAR(10), s.invoice_date, 23) AS invoice_date,
				COALESCE(c.name, N'زبون نقدي') AS customer_name,
				COALESCE(c.phone, '') AS customer_phone,
				COALESCE(c.address, '') AS customer_address,
				s.customer_id,
				COALESCE(s.payment_method, 'cash') AS payment_method,
				CAST(COALESCE(s.total_amount, 0) AS FLOAT) AS total_amount,
				CAST(COALESCE(s.amount_received, 0) AS FLOAT) AS amount_received,
				CAST(COALESCE(s.outstanding_amount, 0) AS FLOAT) AS outstanding_amount,
				COALESCE(s.notes, '') AS notes
			FROM dbo.casherSales s
			LEFT JOIN dbo.Customers c ON c.id = s.customer_id
			WHERE s.is_deleted = 0 ` + saleScope + `
		`
		if !includePOS {
			query += ` AND COALESCE(s.notes, '') LIKE N'[[]SALES_LIST]%'`
		}
		query += ` ORDER BY s.created_at DESC, s.id DESC`

		rows, err := db.QueryContext(r.Context(), query, scopeUser(r))
		if err != nil {
			log.Printf("GetUnifiedSalesHistory error: %T", err)
			saleJSONError(w, http.StatusInternalServerError, "فشل جلب القوائم السابقة")
			return
		}
		defer rows.Close()

		sales := make([]map[string]interface{}, 0)
		for rows.Next() {
			var id int64
			var invNum, invDate, custName, custPhone, custAddr, payMethod, notes string
			var custID sql.NullInt64
			var totalAmt, amtRecv, outAmt float64

			if err := rows.Scan(
				&id, &invNum, &invDate, &custName, &custPhone, &custAddr,
				&custID, &payMethod, &totalAmt, &amtRecv, &outAmt, &notes,
			); err != nil {
				continue
			}

			source := "pos"
			if strings.HasPrefix(notes, "[SALES_LIST]") {
				source = "sales_list"
				if v := salesListNoteField(notes, "الزبون"); v != "" {
					custName = v
				}
				if v := salesListNoteField(notes, "الهاتف"); v != "" {
					custPhone = v
				}
				if v := salesListNoteField(notes, "العنوان"); v != "" {
					custAddr = v
				}
			}

			var cidPtr *int64
			if custID.Valid {
				v := custID.Int64
				cidPtr = &v
			}

			sales = append(sales, map[string]interface{}{
				"id":                 id,
				"sale_source":        source,
				"invoice_number":     invNum,
				"invoice_date":       invDate,
				"customer_id":        cidPtr,
				"customer_name":      custName,
				"customer_phone":     custPhone,
				"customer_address":   custAddr,
				"payment_method":     payMethod,
				"total_amount":       totalAmt,
				"amount_received":    amtRecv,
				"outstanding_amount": outAmt,
				"notes":              notes,
			})
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"sales":   sales,
		})
	}
}
