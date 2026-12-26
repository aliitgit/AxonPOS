package handlers

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

const moneyEpsilon = 0.00005
const movementSaleDelete = "SALE_EDIT"

type SaleItemRequest struct {
	SaleItemID  int64   `json:"sale_item_id,omitempty"`
	ItemID      uint    `json:"item_id"`
	WarehouseID int     `json:"warehouse_id"`
	PackagingID uint    `json:"packaging_id"`
	Quantity    float64 `json:"quantity"`
	UnitPrice   float64 `json:"unit_price"`
	Discount    float64 `json:"discount"`
	LineTotal   float64 `json:"line_total"`
	Notes       *string `json:"notes"`
}

type CreateSaleRequest struct {
	InvoiceNumber      string            `json:"invoice_number"`
	InvoiceDate        string            `json:"invoice_date"`
	WarehouseID        int               `json:"warehouse_id"`
	CustomerID         *int              `json:"customer_id"`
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

// CreateSaleHandler يحفظ قائمة المبيعات ويخصم المخزون ويسجل الأثر في دفتر الحسابات
func CreateSaleHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		fail := func(status int, msg string) {
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": msg})
		}

		var req CreateSaleRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			fail(http.StatusBadRequest, "بيانات الطلب غير صالحة")
			return
		}

		if len(req.Items) == 0 {
			fail(http.StatusBadRequest, "قائمة البيع فارغة ولا تحتوي على مواد.")
			return
		}
		if req.WarehouseID <= 0 {
			fail(http.StatusBadRequest, "المخزن غير محدد. اختر المخزن قبل حفظ الفاتورة.")
			return
		}
		if req.TotalAmount < 0 || req.AmountReceived < 0 || req.DiscountTotal < 0 {
			fail(http.StatusBadRequest, "المبالغ والخصومات يجب ألا تكون سالبة.")
			return
		}

		for _, line := range req.Items {
			if line.WarehouseID != 0 && line.WarehouseID != req.WarehouseID {
				fail(400, "اختر مواد من مخزن الفاتورة فقط")
				return
			}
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
			fail(http.StatusInternalServerError, "تعذر بدء معاملة النظام.")
			return
		}
		defer tx.Rollback()
		if !reserve(w, r, tx) {
			return
		}
		if !saleNotesAllowed(req.Notes) {
			fail(400, "ملاحظات غير صالحة")
			return
		}
		if !checkSale(w, r, tx, req.Items, req.WarehouseID, req.DiscountTotal, req.AmountReceived) {
			return
		}
		subtotal, total, valid := calculateSale(req.Items, req.DiscountTotal, false)
		if !valid || math.Abs(req.TotalAmount-total) > 0.011 || math.Abs(req.Subtotal-subtotal) > 0.011 {
			fail(400, "إجمالي الفاتورة لا يطابق حساب الأسطر")
			return
		}
		req.Subtotal, req.TotalAmount = subtotal, total
		switch req.PaymentMethod {
		case "", "cash", "network", "visa":
		default:
			fail(400, "طريقة الدفع غير صالحة")
			return
		}

		// 1. توليد أو التحقق من رقم الفاتورة
		invoiceNumber := strings.TrimSpace(req.InvoiceNumber)
		if invoiceNumber == "" {
			var nextNum int64
			err = tx.QueryRow(`
				SELECT ISNULL(MAX(TRY_CAST(invoice_number AS BIGINT)), 0) + 1
				FROM casherSales WITH (UPDLOCK, HOLDLOCK)
			`).Scan(&nextNum)
			if err != nil {
				log.Printf("CreateSale: next invoice number error: %T", err)
				fail(http.StatusInternalServerError, "فشل توليد رقم الفاتورة التسلسلي.")
				return
			}
			invoiceNumber = strconv.FormatInt(nextNum, 10)
		}

		if !fits(invoiceNumber, 50) {
			fail(http.StatusBadRequest, "رقم الفاتورة يجب ألا يتجاوز 50 حرفاً.")
			return
		}

		var duplicateCount int
		if err = tx.QueryRow(`
			SELECT COUNT(*) FROM casherSales WITH (UPDLOCK, HOLDLOCK)
			WHERE invoice_number = @p1 AND is_deleted = 0`, invoiceNumber).Scan(&duplicateCount); err != nil {
			fail(http.StatusInternalServerError, "تعذر التحقق من رقم الفاتورة.")
			return
		}
		if duplicateCount > 0 {
			fail(http.StatusConflict, fmt.Sprintf("رقم الفاتورة %s مستخدم في فاتورة أخرى.", invoiceNumber))
			return
		}

		// 2. التحقق من أهلية الزبون قبل الحفظ
		netTotal := math.Max(0, req.TotalAmount)
		received := math.Max(0, req.AmountReceived)
		outstanding := math.Max(0, netTotal-received)

		permCustomer, err := resolvePermanentCustomer(tx, req.CustomerID, req.ConvertToPermanent, parsedDate)
		if err != nil {
			if err == sql.ErrNoRows {
				fail(http.StatusBadRequest, "الزبون المحدد غير موجود.")
				return
			}
			log.Printf("CreateSale: resolve customer error: %T", err)
			fail(http.StatusInternalServerError, "فشل التحقق من حساب الزبون.")
			return
		}

		// منع تسجيل دين أو دفع زائد لتسديد رصيد على زبون نقدي أو غير دائم
		if permCustomer == nil && outstanding > moneyEpsilon {
			fail(http.StatusBadRequest, "لا يمكن تسجيل مبلغ متبقٍ (آجل) لزبون نقدي أو غير دائم.")
			return
		}

		// للزبون غير الدائمي: المبلغ المسجل كدفعة للفاتورة لا يتجاوز قيمتها (الباقي يُرد نقداً في الدرج)
		effectiveReceivedForSale := received
		if permCustomer == nil && received > netTotal {
			effectiveReceivedForSale = netTotal
		}

		// 3. إدخال رأس الفاتورة
		var saleID int64
		err = tx.QueryRow(`
			INSERT INTO casherSales (
				invoice_number, invoice_date, warehouse_id, customer_id, payment_method,
				subtotal, discount_total, total_amount, amount_received, outstanding_amount,
				notes, created_by, created_at, is_deleted
			) VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10, @p11, @p12, GETDATE(), 0);
			SELECT SCOPE_IDENTITY();`,
			invoiceNumber,
			parsedDate,
			req.WarehouseID,
			req.CustomerID,
			getOrDefault(req.PaymentMethod, "cash"),
			req.Subtotal,
			req.DiscountTotal,
			netTotal,
			effectiveReceivedForSale,
			outstanding,
			req.Notes,
			cashierID,
		).Scan(&saleID)
		if err != nil {
			log.Printf("CreateSale: header insert error: %T", err)
			fail(http.StatusInternalServerError, "فشل حفظ رأس الفاتورة")
			return
		}

		// 4. معالجة عناصر السلة وخصم المخزون
		for _, itemReq := range req.Items {
			if itemReq.Quantity <= 0 {
				fail(http.StatusBadRequest, "الكمية يجب أن تكون أكبر من صفر.")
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
				fail(http.StatusBadRequest, fmt.Sprintf("معامل التعبئة غير صالح للمادة ذات المعرف: %d", itemReq.ItemID))
				return
			}

			baseQuantityChange := round4(itemReq.Quantity * factor)

			_, err = tx.Exec(`
				INSERT INTO casherSaleItems (
					sale_id, item_id, packaging_id, quantity, unit_price, discount,
					line_total, notes, is_deleted, packaging_factor, unit_cost_at_sale
				) VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, 0, @p9, (SELECT COALESCE(NULLIF(cost_price,0),purchase_price,0) FROM dbo.item_packagings WHERE id=@p3 AND item_id=@p2))`,
				saleID, itemReq.ItemID, itemReq.PackagingID, itemReq.Quantity,
				itemReq.UnitPrice, itemReq.Discount, itemReq.LineTotal, itemReq.Notes, factor,
			)
			if err != nil {
				fail(http.StatusInternalServerError, "فشل حفظ تفاصيل المواد المباعة.")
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
				saleID, fmt.Sprintf("بيع عبر قائمة رقم: %s", invoiceNumber), cashierID,
			)
			if err != nil {
				fail(http.StatusInternalServerError, "فشل تسجيل حركة المخزن.")
				return
			}
		}

		// 5. تسجيل الحركة في دفتر حساب الزبون الدائمي (الحالات 1، 2، 3 بدون قص المبلغ المستلم)
		var newCustomerBalance *float64
		if permCustomer != nil {
			sid := saleID
			note := fmt.Sprintf("قائمة بيع رقم %s", invoiceNumber)
			if received > netTotal+moneyEpsilon {
				note = fmt.Sprintf("قائمة بيع رقم %s (شامل تسديد من الرصيد السابق)", invoiceNumber)
			}
			if err := appendLedgerEntry(
				tx,
				permCustomer,
				parsedDate,
				"SALE",
				&sid,
				invoiceNumber,
				netTotal, // debit = صافي الفاتورة الكامل
				received, // credit = كامل المبلغ المستلم الفعلي دون قص
				note,
				cashierID,
			); err != nil {
				log.Printf("CreateSale: ledger insert error: %T", err)
				fail(http.StatusInternalServerError, "فشل تسجيل الحركة في دفتر حساب الزبون.")
				return
			}
			bal := permCustomer.Balance
			newCustomerBalance = &bal
		}

		if err := tx.Commit(); err != nil {
			log.Printf("CreateSale: commit error: %T", err)
			fail(http.StatusInternalServerError, "فشل اعتماد عملية الحفظ نهائياً.")
			return
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":              true,
			"message":              "تم حفظ قائمة البيع وتسوية المخزون والحساب بنجاح.",
			"sale_id":              saleID,
			"invoice_no":           invoiceNumber,
			"new_customer_balance": newCustomerBalance,
		})
	}
}

// UpdateSaleHandler يعدّل فاتورة محفوظة ويسوّي المخزون وحسابات الزبائن (بما فيها نقل الفاتورة بين زبونين)
func UpdateSaleHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		fail := func(status int, message string) {
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": message})
		}

		idText := r.URL.Query().Get("id")
		if idText == "" {
			parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
			if len(parts) > 0 {
				idText = parts[len(parts)-1]
			}
		}
		saleID, err := strconv.ParseInt(idText, 10, 64)
		if err != nil || saleID <= 0 {
			fail(http.StatusBadRequest, "معرف الفاتورة غير صالح.")
			return
		}

		var req CreateSaleRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			fail(http.StatusBadRequest, "بيانات التعديل غير صالحة")
			return
		}
		req.InvoiceNumber = strings.TrimSpace(req.InvoiceNumber)
		if req.InvoiceNumber == "" || !fits(req.InvoiceNumber, 50) {
			fail(http.StatusBadRequest, "رقم الفاتورة مطلوب ويجب ألا يتجاوز 50 حرفاً.")
			return
		}
		parsedDate, err := time.Parse("2006-01-02", req.InvoiceDate)
		if err != nil {
			fail(http.StatusBadRequest, "تاريخ الفاتورة غير صالح. استخدم YYYY-MM-DD.")
			return
		}
		if len(req.Items) == 0 {
			fail(http.StatusBadRequest, "لا يمكن حفظ فاتورة فارغة. أضف مادة واحدة على الأقل.")
			return
		}
		if req.DiscountTotal < 0 || req.AmountReceived < 0 {
			fail(http.StatusBadRequest, "الخصومات والمبلغ المستلم يجب ألا تكون سالبة.")
			return
		}

		tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
		if err != nil {
			fail(http.StatusInternalServerError, "تعذر بدء معاملة تعديل الفاتورة.")
			return
		}
		defer tx.Rollback()
		if !reserve(w, r, tx) {
			return
		}

		// 1. قفل رأس الفاتورة وقراءة بياناتها المالية السابقة قبل التعديل
		var originalWarehouseID int
		var oldInvoiceNumber string
		var oldCustomerID sql.NullInt64
		var oldTotalAmount, oldAmountReceived float64

		err = tx.QueryRow(`
			SELECT warehouse_id, invoice_number, customer_id,
			       ISNULL(total_amount, 0), ISNULL(amount_received, 0)
			FROM casherSales s WITH (UPDLOCK, HOLDLOCK)
			WHERE s.id = @p1 AND s.is_deleted = 0 AND ISNULL(s.notes,'') NOT LIKE N'[[]SALES_LIST]%'`+saleScope,
			saleID, scopeUser(r),
		).Scan(&originalWarehouseID, &oldInvoiceNumber, &oldCustomerID, &oldTotalAmount, &oldAmountReceived)
		if err == sql.ErrNoRows {
			fail(http.StatusNotFound, "الفاتورة غير موجودة أو تم حذفها.")
			return
		}
		if err != nil {
			log.Printf("UpdateSale: lock sale header error: %T", err)
			fail(http.StatusInternalServerError, "تعذر قراءة الفاتورة قبل التعديل.")
			return
		}

		roleID, _ := r.Context().Value("role_id").(int)
		if roleID != 1 {
			warehouseIDs, _ := r.Context().Value("warehouse_ids").([]int)
			allowed := false
			for _, id := range warehouseIDs {
				if id == originalWarehouseID {
					allowed = true
					break
				}
			}
			if !allowed {
				fail(http.StatusForbidden, "لا تملك صلاحية تعديل فاتورة هذا المخزن.")
				return
			}
		}

		if originalWarehouseID <= 0 {
			fail(http.StatusBadRequest, "هذه الفاتورة محفوظة بدون مخزن.")
			return
		}
		if req.WarehouseID == 0 {
			req.WarehouseID = originalWarehouseID
		}
		if !saleNotesAllowed(req.Notes) || !checkSale(w, r, tx, req.Items, req.WarehouseID, req.DiscountTotal, req.AmountReceived) {
			if !saleNotesAllowed(req.Notes) {
				fail(400, "ملاحظات غير صالحة")
			}
			return
		}
		switch req.PaymentMethod {
		case "", "cash", "network", "visa":
		default:
			fail(400, "طريقة الدفع غير صالحة")
			return
		}
		if req.WarehouseID != originalWarehouseID {
			fail(http.StatusBadRequest, "لا يمكن تغيير مخزن الفاتورة أثناء التعديل.")
			return
		}

		var duplicateCount int
		if err = tx.QueryRow(`
			SELECT COUNT(*) FROM casherSales WITH (UPDLOCK, HOLDLOCK)
			WHERE invoice_number = @p1 AND id <> @p2 AND is_deleted = 0`,
			req.InvoiceNumber, saleID).Scan(&duplicateCount); err != nil {
			fail(http.StatusInternalServerError, "تعذر التحقق من رقم الفاتورة.")
			return
		}
		if duplicateCount > 0 {
			fail(http.StatusConflict, fmt.Sprintf("رقم الفاتورة %s مستخدم في فاتورة أخرى.", req.InvoiceNumber))
			return
		}

		// 2. قراءة الأسطر القديمة وحساب المجاميع الجديدة
		type oldSaleLineInfo struct {
			ItemID      int
			PackagingID int
			Factor      float64
		}
		oldLinesByID := make(map[int64]oldSaleLineInfo)
		oldBaseByItem := make(map[int]float64)
		oldPackagingByItem := make(map[int]int)

		oldRows, err := tx.Query(`
			SELECT si.id, si.item_id, si.packaging_id, si.quantity,
			       ISNULL(NULLIF(si.packaging_factor, 0), ISNULL(p.factor, 1))
			FROM casherSaleItems si WITH (UPDLOCK, HOLDLOCK)
			LEFT JOIN item_packagings p ON p.id = si.packaging_id AND p.item_id = si.item_id
			WHERE si.sale_id = @p1 AND si.is_deleted = 0`,
			saleID,
		)
		if err != nil {
			fail(http.StatusInternalServerError, "تعذر قراءة تفاصيل الفاتورة القديمة.")
			return
		}
		for oldRows.Next() {
			var saleItemID int64
			var itemID, packagingID int
			var quantity, factor float64
			if err := oldRows.Scan(&saleItemID, &itemID, &packagingID, &quantity, &factor); err != nil {
				oldRows.Close()
				fail(http.StatusInternalServerError, "تعذر تحليل تفاصيل الفاتورة القديمة.")
				return
			}
			if factor <= 0 {
				fail(400, "معامل التعبئة غير صالح")
				return
			}
			oldBaseByItem[itemID] += round4(quantity * factor)
			oldLinesByID[saleItemID] = oldSaleLineInfo{ItemID: itemID, PackagingID: packagingID, Factor: factor}
			if _, ok := oldPackagingByItem[itemID]; !ok {
				oldPackagingByItem[itemID] = packagingID
			}
		}
		oldRows.Close()

		type preparedSaleLine struct {
			SaleItemID  int64
			ItemID      uint
			PackagingID uint
			Factor      float64
			Quantity    float64
			UnitPrice   float64
			Discount    float64
			LineTotal   float64
			Notes       *string
		}

		newBaseByItem := make(map[int]float64)
		newPackagingByItem := make(map[int]int)
		preparedLines := make([]preparedSaleLine, 0, len(req.Items))
		calculatedSubtotal := 0.0
		calculatedLineDiscount := 0.0
		seenSaleItemIDs := make(map[int64]bool)

		for index, item := range req.Items {
			if item.ItemID == 0 || item.PackagingID == 0 {
				fail(http.StatusBadRequest, fmt.Sprintf("المادة أو التعبئة غير صالحة في السطر %d.", index+1))
				return
			}
			if item.Quantity <= 0 || item.UnitPrice < 0 || item.Discount < 0 {
				fail(http.StatusBadRequest, fmt.Sprintf("الكمية أو السعر أو الخصم غير صالح في السطر %d.", index+1))
				return
			}
			if item.WarehouseID != 0 && item.WarehouseID != originalWarehouseID {
				fail(http.StatusBadRequest, "يجب أن تبقى جميع مواد الفاتورة في مخزن الفاتورة الأصلي.")
				return
			}

			var factor float64
			var existingSaleItemID int64
			previous, hasPrevious := oldLinesByID[item.SaleItemID]
			isExistingLine := item.SaleItemID > 0 && hasPrevious && previous.ItemID == int(item.ItemID)
			if isExistingLine {
				if seenSaleItemIDs[item.SaleItemID] {
					fail(http.StatusBadRequest, "تم إرسال سطر الفاتورة نفسه أكثر من مرة.")
					return
				}
				seenSaleItemIDs[item.SaleItemID] = true
				existingSaleItemID = item.SaleItemID
			}
			if isExistingLine && previous.PackagingID == int(item.PackagingID) {
				factor = previous.Factor
			} else {
				err = tx.QueryRow(`SELECT factor FROM item_packagings WHERE id = @p1 AND item_id = @p2`,
					item.PackagingID, item.ItemID).Scan(&factor)
				if err == sql.ErrNoRows {
					fail(http.StatusBadRequest, fmt.Sprintf("التعبئة المحددة غير مرتبطة بالمادة ذات المعرف %d.", item.ItemID))
					return
				}
				if err != nil {
					fail(http.StatusInternalServerError, "تعذر جلب معامل تحويل التعبئة.")
					return
				}
			}
			if factor <= 0 {
				fail(http.StatusBadRequest, fmt.Sprintf("معامل التعبئة غير صالح للمادة ذات المعرف %d.", item.ItemID))
				return
			}

			gross := round4(item.Quantity * item.UnitPrice)
			if item.Discount > gross+moneyEpsilon {
				fail(http.StatusBadRequest, fmt.Sprintf("خصم السطر أكبر من إجماليه في السطر %d.", index+1))
				return
			}
			lineTotal := math.Max(0, gross-item.Discount)
			itemID := int(item.ItemID)
			newBaseByItem[itemID] += round4(item.Quantity * factor)
			newPackagingByItem[itemID] = int(item.PackagingID)
			calculatedSubtotal = round4(calculatedSubtotal + gross)
			calculatedLineDiscount += item.Discount
			preparedLines = append(preparedLines, preparedSaleLine{
				SaleItemID: existingSaleItemID, ItemID: item.ItemID, PackagingID: item.PackagingID,
				Factor: factor, Quantity: item.Quantity, UnitPrice: item.UnitPrice,
				Discount: item.Discount, LineTotal: lineTotal, Notes: item.Notes,
			})
		}

		if req.DiscountTotal+moneyEpsilon < calculatedLineDiscount || req.DiscountTotal > calculatedSubtotal+moneyEpsilon {
			fail(http.StatusBadRequest, "إجمالي الخصم لا يتوافق مع خصومات المواد وإجمالي الفاتورة.")
			return
		}
		calculatedTotal := math.Max(0, calculatedSubtotal-req.DiscountTotal)
		newReceived := math.Max(0, req.AmountReceived)
		calculatedOutstanding := math.Max(0, calculatedTotal-newReceived)
		req.PaymentMethod = getOrDefault(req.PaymentMethod, "cash")

		var cashierID *int
		if userID := r.Context().Value("user_id"); userID != nil {
			if id, ok := userID.(int); ok {
				cashierID = &id
			}
		}

		// 3. التحقق من الزبون الجديد وأهليته قبل أي تعديل
		newPermCustomer, err := resolvePermanentCustomer(tx, req.CustomerID, req.ConvertToPermanent, parsedDate)
		if err != nil {
			if err == sql.ErrNoRows {
				fail(http.StatusBadRequest, "الزبون الجديد المحدد غير موجود.")
				return
			}
			fail(http.StatusInternalServerError, "تعذر التحقق من حساب الزبون الجديد.")
			return
		}
		if newPermCustomer == nil && calculatedOutstanding > moneyEpsilon {
			fail(http.StatusBadRequest, "لا يمكن تسجيل مبلغ متبقٍ (آجل) لزبون نقدي أو غير دائم.")
			return
		}

		effectiveReceivedForSale := newReceived
		if newPermCustomer == nil && newReceived > calculatedTotal {
			effectiveReceivedForSale = calculatedTotal
		}

		// 4. تسوية فرق المخزون
		itemIDs := make(map[int]bool)
		for id := range oldBaseByItem {
			itemIDs[id] = true
		}
		for id := range newBaseByItem {
			itemIDs[id] = true
		}
		orderedIDs := make([]int, 0, len(itemIDs))
		for id := range itemIDs {
			orderedIDs = append(orderedIDs, id)
		}
		sort.Ints(orderedIDs)

		for _, itemID := range orderedIDs {
			delta := newBaseByItem[itemID] - oldBaseByItem[itemID]
			if math.Abs(delta) < 0.00005 {
				continue
			}
			packagingID := newPackagingByItem[itemID]
			if packagingID == 0 {
				packagingID = oldPackagingByItem[itemID]
			}

			var balanceAfter float64
			err := tx.QueryRow(`
				UPDATE WarehouseStocks
				SET current_quantity = current_quantity - @p1, updated_at = GETDATE()
				OUTPUT INSERTED.current_quantity
				WHERE warehouse_id = @p2 AND item_id = @p3`,
				delta, originalWarehouseID, itemID,
			).Scan(&balanceAfter)
			if err == sql.ErrNoRows {
				fail(http.StatusBadRequest, fmt.Sprintf("لا يوجد سجل رصيد مخزني للمادة ذات المعرف %d.", itemID))
				return
			}
			if err != nil {
				fail(http.StatusInternalServerError, "فشل تسوية فرق رصيد المخزن.")
				return
			}

			_, err = tx.Exec(`
				INSERT INTO StockMovements (
					warehouse_id, item_id, packaging_id, movement_type,
					quantity_change, balance_after, reference_id, notes, created_by, created_at
				) VALUES (@p1, @p2, @p3, 'SALE_EDIT', @p4, @p5, @p6, @p7, @p8, GETDATE())`,
				originalWarehouseID, itemID, packagingID, -delta, balanceAfter,
				saleID, fmt.Sprintf("تعديل فاتورة رقم: %s - تسوية فرق المخزون", req.InvoiceNumber), cashierID,
			)
			if err != nil {
				fail(http.StatusInternalServerError, "فشل تسجيل حركة تسوية المخزون.")
				return
			}
		}

		// 5. تحديث رأس الفاتورة وأسطرها
		_, err = tx.Exec(`
			UPDATE casherSales
			SET invoice_number = @p1, invoice_date = @p2, customer_id = @p3, payment_method = @p4,
			    subtotal = @p5, discount_total = @p6, total_amount = @p7,
			    amount_received = @p8, outstanding_amount = @p9, notes = @p10
			WHERE id = @p11 AND is_deleted = 0`,
			req.InvoiceNumber, parsedDate, req.CustomerID, req.PaymentMethod,
			calculatedSubtotal, req.DiscountTotal, calculatedTotal,
			effectiveReceivedForSale, calculatedOutstanding, req.Notes, saleID,
		)
		if err != nil {
			fail(http.StatusInternalServerError, "فشل تحديث رأس الفاتورة.")
			return
		}

		keptSaleItemIDs := make(map[int64]bool)
		savedItems := make([]map[string]interface{}, 0, len(preparedLines))

		for _, line := range preparedLines {
			var savedLineID int64
			if line.SaleItemID > 0 {
				result, updateErr := tx.Exec(`
					UPDATE casherSaleItems
					SET item_id = @p1, packaging_id = @p2, quantity = @p3, unit_price = @p4,
					    discount = @p5, line_total = @p6, notes = @p7, packaging_factor = @p8,
 unit_cost_at_sale=CASE WHEN packaging_id=@p2 THEN unit_cost_at_sale ELSE (SELECT COALESCE(NULLIF(cost_price,0),purchase_price,0) FROM dbo.item_packagings WHERE id=@p2 AND item_id=@p1) END
					WHERE id = @p9 AND sale_id = @p10 AND is_deleted = 0`,
					line.ItemID, line.PackagingID, line.Quantity, line.UnitPrice,
					line.Discount, line.LineTotal, line.Notes, line.Factor, line.SaleItemID, saleID,
				)
				if updateErr != nil {
					fail(http.StatusInternalServerError, "فشل تحديث أحد أسطر الفاتورة.")
					return
				}
				affected, rowsErr := result.RowsAffected()
				if rowsErr != nil || affected != 1 {
					fail(http.StatusConflict, "تغير أحد أسطر الفاتورة أثناء التعديل. أعد فتح الفاتورة وحاول مرة أخرى.")
					return
				}
				savedLineID = line.SaleItemID
				keptSaleItemIDs[savedLineID] = true
			} else {
				err = tx.QueryRow(`
					INSERT INTO casherSaleItems (
						sale_id, item_id, packaging_id, quantity, unit_price,
						discount, line_total, notes, is_deleted, packaging_factor, unit_cost_at_sale
					)
					OUTPUT INSERTED.id
					VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, 0, @p9, (SELECT COALESCE(NULLIF(cost_price,0),purchase_price,0) FROM dbo.item_packagings WHERE id=@p3 AND item_id=@p2))`,
					saleID, line.ItemID, line.PackagingID, line.Quantity,
					line.UnitPrice, line.Discount, line.LineTotal, line.Notes, line.Factor,
				).Scan(&savedLineID)
				if err != nil {
					fail(http.StatusInternalServerError, "فشل إضافة أحد أسطر الفاتورة.")
					return
				}
			}

			savedItems = append(savedItems, map[string]interface{}{
				"sale_item_id":     savedLineID,
				"item_id":          line.ItemID,
				"packaging_id":     line.PackagingID,
				"packaging_factor": line.Factor,
			})
		}

		for oldLineID := range oldLinesByID {
			if keptSaleItemIDs[oldLineID] {
				continue
			}
			if _, err = tx.Exec(`UPDATE casherSaleItems SET is_deleted = 1 WHERE id = @p1 AND sale_id = @p2 AND is_deleted = 0`,
				oldLineID, saleID); err != nil {
				fail(http.StatusInternalServerError, "فشل حذف أحد أسطر الفاتورة القديمة.")
				return
			}
		}

		// 6. التسوية المحاسبية الدقيقة لدفتر الحسابات (الحالة السادسة)
		var oldCustPtr *int
		if oldCustomerID.Valid {
			v := int(oldCustomerID.Int64)
			oldCustPtr = &v
		}
		oldPermCustomer, err := getActivePermanentCustomer(tx, oldCustPtr)
		if err != nil {
			fail(http.StatusInternalServerError, "تعذر قراءة حساب الزبون السابق للفاتورة.")
			return
		}

		sid := saleID
		samePermanentCustomer := oldPermCustomer != nil && newPermCustomer != nil && oldPermCustomer.ID == newPermCustomer.ID

		if samePermanentCustomer {
			// نفس الزبون الدائمي: نحسب صافي فرق الفاتورة وصافي فرق الدفعة
			deltaTotal := calculatedTotal - oldTotalAmount
			deltaReceived := newReceived - oldAmountReceived

			var debitAdj, creditAdj float64
			if deltaTotal >= 0 {
				debitAdj += deltaTotal
			} else {
				creditAdj += -deltaTotal
			}
			if deltaReceived >= 0 {
				creditAdj += deltaReceived
			} else {
				debitAdj += -deltaReceived
			}

			if math.Abs(debitAdj-creditAdj) > moneyEpsilon || debitAdj > moneyEpsilon || creditAdj > moneyEpsilon {
				if err := appendLedgerEntry(
					tx,
					newPermCustomer,
					parsedDate,
					"SALE_EDIT",
					&sid,
					req.InvoiceNumber,
					debitAdj,
					creditAdj,
					fmt.Sprintf("تعديل قائمة بيع رقم %s (تسوية الفروقات)", req.InvoiceNumber),
					cashierID,
				); err != nil {
					fail(http.StatusInternalServerError, "فشل تسجيل تسوية التعديل في دفتر الزبون.")
					return
				}
			}
		} else {
			// أ. إذا كان الزبون السابق حساباً دائماً: نعكس الأثر الكامل للفاتورة القديمة عن ذمته بقيد مستقل
			if oldPermCustomer != nil && (oldTotalAmount > moneyEpsilon || oldAmountReceived > moneyEpsilon) {
				targetLabel := "الزبون النقدي"
				if req.CustomerID != nil && *req.CustomerID > 1 {
					targetLabel = fmt.Sprintf("زبون آخر (#%d)", *req.CustomerID)
				}
				if err := appendLedgerEntry(
					tx,
					oldPermCustomer,
					parsedDate,
					"SALE_EDIT",
					&sid,
					oldInvoiceNumber,
					oldAmountReceived, // عكس الدفعة السابقة كمدين
					oldTotalAmount,    // عكس قيمة الفاتورة السابقة كدائن (إسقاط الدين)
					fmt.Sprintf("إلغاء أثر قائمة رقم %s من الحساب لنقلها إلى %s", oldInvoiceNumber, targetLabel),
					cashierID,
				); err != nil {
					fail(http.StatusInternalServerError, "فشل إسقاط أثر الفاتورة من حساب الزبون السابق.")
					return
				}
			}

			// ب. إذا كان الزبون الجديد حساباً دائماً: نطبّق الأثر الكامل للفاتورة المعدلة على حسابه
			if newPermCustomer != nil {
				if err := appendLedgerEntry(
					tx,
					newPermCustomer,
					parsedDate,
					"SALE_EDIT",
					&sid,
					req.InvoiceNumber,
					calculatedTotal, // كامل صافي الفاتورة الجديدة كمدين
					newReceived,     // كامل المبلغ المستلم الجديد كدائن
					fmt.Sprintf("ترحيل قائمة بيع معدّلة رقم %s إلى الحساب", req.InvoiceNumber),
					cashierID,
				); err != nil {
					fail(http.StatusInternalServerError, "فشل ترحيل الفاتورة إلى حساب الزبون الجديد.")
					return
				}
			}
		}

		if err := tx.Commit(); err != nil {
			log.Printf("UpdateSale: commit error: %T", err)
			fail(http.StatusInternalServerError, "فشل اعتماد تعديلات الفاتورة.")
			return
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":            true,
			"message":            "تم تحديث الفاتورة وتسوية المخزون وحساب الزبون بنجاح.",
			"sale_id":            saleID,
			"invoice_no":         req.InvoiceNumber,
			"subtotal":           calculatedSubtotal,
			"discount_total":     req.DiscountTotal,
			"total_amount":       calculatedTotal,
			"amount_received":    effectiveReceivedForSale,
			"outstanding_amount": calculatedOutstanding,
			"items":              savedItems,
		})
	}
}

func getOrDefault(val, def string) string {
	if val == "" {
		return def
	}
	return val
}

// DeleteSaleHandler يحذف فاتورة ويعيد موادها للمخزن ويسقط أثرها المالي من دفتر الزبون الدائمي
func DeleteSaleHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		fail := func(status int, message string) {
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": message})
		}

		idText := r.URL.Query().Get("id")
		if idText == "" {
			parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
			if len(parts) > 0 {
				idText = parts[len(parts)-1]
			}
		}
		saleID, err := strconv.ParseInt(idText, 10, 64)
		if err != nil || saleID <= 0 {
			fail(http.StatusBadRequest, "معرف الفاتورة غير صالح.")
			return
		}

		tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
		if err != nil {
			fail(http.StatusInternalServerError, "تعذر بدء معاملة حذف الفاتورة.")
			return
		}
		defer tx.Rollback()
		if !reserve(w, r, tx) {
			return
		}

		var headerWarehouse sql.NullInt64
		var invoiceNumber string
		var customerID sql.NullInt64
		var totalAmount, amountReceived float64

		err = tx.QueryRow(`
			SELECT warehouse_id, invoice_number, customer_id,
			       ISNULL(total_amount, 0), ISNULL(amount_received, 0)
			FROM casherSales s WITH (UPDLOCK, HOLDLOCK)
			WHERE s.id = @p1 AND s.is_deleted = 0 AND ISNULL(s.notes,'') NOT LIKE N'[[]SALES_LIST]%'`+saleScope, saleID, scopeUser(r),
		).Scan(&headerWarehouse, &invoiceNumber, &customerID, &totalAmount, &amountReceived)
		if err == sql.ErrNoRows {
			fail(http.StatusNotFound, "الفاتورة غير موجودة أو تم حذفها مسبقاً.")
			return
		}
		if err != nil {
			fail(http.StatusInternalServerError, "تعذر قراءة الفاتورة قبل الحذف.")
			return
		}
		warehouseID := int(headerWarehouse.Int64)

		roleID, _ := r.Context().Value("role_id").(int)
		if roleID != 1 {
			warehouseIDs, _ := r.Context().Value("warehouse_ids").([]int)
			allowed := false
			for _, id := range warehouseIDs {
				if id == warehouseID {
					allowed = true
					break
				}
			}
			if !allowed {
				fail(http.StatusForbidden, "لا تملك صلاحية حذف فاتورة هذا المخزن.")
				return
			}
		}
		if warehouseID <= 0 {
			fail(http.StatusBadRequest, "هذه الفاتورة محفوظة بدون مخزن.")
			return
		}

		type returnLine struct {
			ItemID      int
			PackagingID int
			Base        float64
		}
		var lines []returnLine
		rows, err := tx.Query(`
			SELECT si.item_id, MIN(si.packaging_id),
			       SUM(ROUND(si.quantity * ISNULL(NULLIF(si.packaging_factor, 0), ISNULL(p.factor, 1)),4))
			FROM casherSaleItems si
			LEFT JOIN item_packagings p ON p.id = si.packaging_id AND p.item_id = si.item_id
			WHERE si.sale_id = @p1 AND si.is_deleted = 0
			GROUP BY si.item_id
			ORDER BY si.item_id`, saleID)
		if err != nil {
			fail(http.StatusInternalServerError, "تعذر قراءة مواد الفاتورة.")
			return
		}
		for rows.Next() {
			var l returnLine
			if err := rows.Scan(&l.ItemID, &l.PackagingID, &l.Base); err != nil {
				rows.Close()
				fail(http.StatusInternalServerError, "تعذر تحليل مواد الفاتورة.")
				return
			}
			lines = append(lines, l)
		}
		rows.Close()

		var cashierID *int
		if userID := r.Context().Value("user_id"); userID != nil {
			if id, ok := userID.(int); ok {
				cashierID = &id
			}
		}

		for _, l := range lines {
			if l.Base <= 0 {
				continue
			}
			var balance float64
			err = tx.QueryRow(`
				UPDATE WarehouseStocks
				SET current_quantity = current_quantity + @p1, updated_at = GETDATE()
				OUTPUT INSERTED.current_quantity
				WHERE warehouse_id = @p2 AND item_id = @p3`,
				l.Base, warehouseID, l.ItemID).Scan(&balance)
			if err == sql.ErrNoRows {
				_, err = tx.Exec(`
					INSERT INTO WarehouseStocks (warehouse_id, item_id, current_quantity, updated_at)
					VALUES (@p1, @p2, @p3, GETDATE())`, warehouseID, l.ItemID, l.Base)
				balance = l.Base
			}
			if err != nil {
				fail(http.StatusInternalServerError, "فشل إرجاع المواد إلى المخزن.")
				return
			}

			_, err = tx.Exec(`
				INSERT INTO StockMovements (
					warehouse_id, item_id, packaging_id, movement_type,
					quantity_change, balance_after, reference_id, notes, created_by, created_at
				) VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, GETDATE())`,
				warehouseID, l.ItemID, l.PackagingID, movementSaleDelete, l.Base, balance,
				saleID, fmt.Sprintf("حذف فاتورة رقم: %s - إرجاع المواد للمخزن", invoiceNumber), cashierID,
			)
			if err != nil {
				fail(http.StatusInternalServerError, "فشل تسجيل حركة إرجاع المخزون.")
				return
			}
		}

		// إسقاط الأثر المالي للفاتورة المحذوفة من دفتر حساب الزبون الدائمي (الحالة الخامسة)
		if customerID.Valid && customerID.Int64 > 1 {
			cid := int(customerID.Int64)
			permCustomer, err := getActivePermanentCustomer(tx, &cid)
			if err != nil {
				fail(http.StatusInternalServerError, "تعذر قراءة حساب الزبون لإلغاء أثر الفاتورة.")
				return
			}
			if permCustomer != nil {
				// نحسب الأثر الفعلي المسجل في الدفتر لهذه الفاتورة لضمان الدقة حتى لو سُدد أكثر من قيمتها
				var netDebit, netCredit float64
				err = tx.QueryRow(`
					SELECT ISNULL(SUM(debit), 0), ISNULL(SUM(credit), 0)
					FROM dbo.customerLedger WITH (UPDLOCK, HOLDLOCK)
					WHERE sale_id = @p1 AND customer_id = @p2`,
					saleID, permCustomer.ID,
				).Scan(&netDebit, &netCredit)
				if err != nil {
					fail(500, "تعذر التحقق من حساب الفاتورة")
					return
				}

				// في حال لم تُوجد قيود سابقة لسبب تاريخي، نعود لقيم رأس الفاتورة
				if netDebit == 0 && netCredit == 0 {
					netDebit = totalAmount
					netCredit = amountReceived
				}

				if netDebit > moneyEpsilon || netCredit > moneyEpsilon {
					sid := saleID
					if err := appendLedgerEntry(
						tx,
						permCustomer,
						time.Now(),
						"SALE_DELETE",
						&sid,
						invoiceNumber,
						netCredit, // عكس المدفوعات المسجلة للفاتورة كمدين
						netDebit,  // عكس قيمة الفاتورة المسجلة كدائن (إلغاء الدين بالكامل)
						fmt.Sprintf("حذف قائمة بيع رقم %s وإلغاء أثرها من الحساب", invoiceNumber),
						cashierID,
					); err != nil {
						fail(http.StatusInternalServerError, "فشل تسجيل قيد إلغاء الفاتورة في دفتر الزبون.")
						return
					}
				}
			}
		}

		if _, err = tx.Exec(`
			UPDATE casherSaleItems SET is_deleted = 1, deleted_at = GETDATE()
			WHERE sale_id = @p1 AND is_deleted = 0`, saleID); err != nil {
			fail(http.StatusInternalServerError, "فشل أرشفة مواد الفاتورة.")
			return
		}
		if _, err = tx.Exec(`
			UPDATE casherSales SET is_deleted = 1, deleted_at = GETDATE(), deleted_by = @p2
			WHERE id = @p1`, saleID, cashierID); err != nil {
			fail(http.StatusInternalServerError, "فشل حذف الفاتورة.")
			return
		}

		if err := tx.Commit(); err != nil {
			fail(http.StatusInternalServerError, "فشل اعتماد حذف الفاتورة.")
			return
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":    true,
			"message":    "تم حذف الفاتورة وإرجاع موادها وإلغاء أثرها المالي من حساب الزبون.",
			"sale_id":    saleID,
			"invoice_no": invoiceNumber,
		})
	}
}

type permanentCustomerInfo struct {
	ID          int
	Name        string
	IsPermanent bool
	AccountID   int
	HasAccount  bool
	Balance     float64
}

// يقرأ حساب الزبون الدائمي النشط دون إنشاء حساب جديد (يُستخدم في التعديل والحذف)
func getActivePermanentCustomer(tx *sql.Tx, customerID *int) (*permanentCustomerInfo, error) {
	if customerID == nil || *customerID <= 1 {
		return nil, nil
	}

	var info permanentCustomerInfo
	err := tx.QueryRow(`
		SELECT id, name, CAST(is_permanent AS BIT)
		FROM dbo.Customers WITH (UPDLOCK, HOLDLOCK)
		WHERE id = @p1 AND is_deleted = 0`,
		*customerID,
	).Scan(&info.ID, &info.Name, &info.IsPermanent)
	if err == sql.ErrNoRows || err == nil && !info.IsPermanent {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	err = tx.QueryRow(`
		SELECT id, current_balance
		FROM dbo.customerAccounts WITH (UPDLOCK, HOLDLOCK)
		WHERE customer_id = @p1 AND is_active = 1`,
		info.ID,
	).Scan(&info.AccountID, &info.Balance)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	info.HasAccount = true
	return &info, nil
}

// يقرأ حالة الزبون وحسابه الدائمي إن وُجد، أو يحوّله إلى حساب دائمي إذا طُلب ذلك
func resolvePermanentCustomer(
	tx *sql.Tx,
	customerID *int,
	convertToPermanent bool,
	entryDate time.Time,
) (*permanentCustomerInfo, error) {
	if customerID == nil || *customerID <= 1 {
		return nil, nil
	}

	var info permanentCustomerInfo
	err := tx.QueryRow(`
		SELECT id, name, CAST(is_permanent AS BIT)
		FROM dbo.Customers WITH (UPDLOCK, HOLDLOCK)
		WHERE id = @p1 AND is_deleted = 0`,
		*customerID,
	).Scan(&info.ID, &info.Name, &info.IsPermanent)
	if err != nil {
		return nil, err
	}

	if !info.IsPermanent {
		if !convertToPermanent {
			return nil, nil
		}
		if _, err := tx.Exec(`
			UPDATE dbo.Customers
			SET is_permanent = 1
			WHERE id = @p1 AND is_deleted = 0`,
			info.ID,
		); err != nil {
			return nil, err
		}
		info.IsPermanent = true
	}

	err = tx.QueryRow(`
		SELECT id, current_balance
		FROM dbo.customerAccounts WITH (UPDLOCK, HOLDLOCK)
		WHERE customer_id = @p1 AND is_active = 1`,
		info.ID,
	).Scan(&info.AccountID, &info.Balance)

	if err == sql.ErrNoRows {
		var newAccID int
		err = tx.QueryRow(`
			INSERT INTO dbo.customerAccounts
				(customer_id, opening_balance, opening_date, current_balance, is_active)
			OUTPUT INSERTED.id
			VALUES (@p1, 0, @p2, 0, 1)`,
			info.ID, entryDate,
		).Scan(&newAccID)
		if err != nil {
			return nil, err
		}
		info.AccountID = newAccID
		info.HasAccount = true
		info.Balance = 0
		return &info, nil
	}
	if err != nil {
		return nil, err
	}

	info.HasAccount = true
	return &info, nil
}

// يضيف حركة في customerLedger ويحدّث current_balance في customerAccounts وفق المعادلة الصارمة
func appendLedgerEntry(
	tx *sql.Tx,
	acc *permanentCustomerInfo,
	entryDate time.Time,
	entryType string,
	saleID *int64,
	invoiceNumber string,
	debit float64,
	credit float64,
	notes string,
	cashierID *int,
) error {
	if acc == nil || !acc.HasAccount {
		return nil
	}
	if debit < 0 {
		debit = 0
	}
	if credit < 0 {
		credit = 0
	}

	balanceBefore := acc.Balance
	debit, credit = round4(debit), round4(credit)
	balanceAfter := round4(balanceBefore + debit - credit)

	var saleIDArg interface{}
	if saleID != nil && *saleID > 0 {
		saleIDArg = *saleID
	}

	_, err := tx.Exec(`
		INSERT INTO dbo.customerLedger
			(account_id, customer_id, entry_date, entry_type, sale_id, invoice_number,
			 debit, credit, balance_before, balance_after, notes, created_by)
		VALUES
			(@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10, @p11, @p12)`,
		acc.AccountID,
		acc.ID,
		entryDate,
		entryType,
		saleIDArg,
		invoiceNumber,
		debit,
		credit,
		balanceBefore,
		balanceAfter,
		notes,
		cashierID,
	)
	if err != nil {
		return err
	}

	_, err = tx.Exec(`
		UPDATE dbo.customerAccounts
		SET current_balance = @p1
		WHERE id = @p2`,
		balanceAfter, acc.AccountID,
	)
	if err != nil {
		return err
	}

	acc.Balance = balanceAfter
	return nil
}
