package handlers

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

// ============================================================================
// إدارة قائمة البيع المحفوظة: GET (تفاصيل) / PUT (تعديل في مكانها) / DELETE (حذف ناعم)
// المسار المقترح: /api/sales/lists/manage?id=123
//
// المبادئ:
//   1) التسوية المخزنية تُحسب من حركات StockMovements الفعلية (SALE / SALE_EDIT) لكل (مخزن، مادة)،
//      لأن القائمة قد تضم مواد من عدة مخازن ورأسها بلا مخزن.
//   2) التسوية المالية تُحسب من دفتر الزبون (SALE / SALE_EDIT) لهذه القائمة وليس من رأسها فقط.
//   3) كل شيء داخل معاملة SERIALIZABLE واحدة؛ أي فشل = لا تغيير.
// ============================================================================

const salesListTag = "[SALES_LIST]"
const slmStockEps = 0.00005

type slmErr struct {
	Status int
	Msg    string
}

func (e *slmErr) Error() string { return e.Msg }

func slmFailf(status int, format string, a ...interface{}) error {
	return &slmErr{Status: status, Msg: fmt.Sprintf(format, a...)}
}

func slmJSON(w http.ResponseWriter, status int, payload interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func slmWriteErr(w http.ResponseWriter, err error) {
	var se *slmErr
	if errors.As(err, &se) {
		slmJSON(w, se.Status, map[string]interface{}{"success": false, "message": se.Msg})
		return
	}
	log.Printf("SalesListManage: %T", err)
	slmJSON(w, http.StatusInternalServerError, map[string]interface{}{
		"success": false, "message": "حدث خطأ غير متوقع أثناء معالجة قائمة البيع.",
	})
}

func slmRound2(v float64) float64 { return math.Round(v*100) / 100 }

type slmQuerier interface {
	Query(query string, args ...interface{}) (*sql.Rows, error)
	QueryRow(query string, args ...interface{}) *sql.Row
}

type slmLine struct {
	UnitCost    sql.NullFloat64
	ID          int64
	ItemID      int
	PackagingID int
	ItemName    string
	ItemCode    string
	UnitName    string
	Factor      float64
	Qty         float64
	Price       float64
	Discount    float64
	Total       float64
	Notes       string
	WH          int
}

type slmKey struct{ WH, Item int }
type slmHeld struct {
	Base float64
	Pkg  int
}

type slmHeader struct {
	ID          int64
	Invoice     string
	Date        string
	WarehouseID int
	CustomerID  *int
	Method      string
	Subtotal    float64
	Discount    float64
	Total       float64
	Received    float64
	Outstanding float64
	Notes       string
}

// صلاحية المخازن: المدير مطلق، وغيره ضمن مخازنه فقط
func slmAllowed(r *http.Request, warehouses ...int) bool {
	if roleID, _ := r.Context().Value("role_id").(int); roleID == 1 {
		return true
	}
	allowed, _ := r.Context().Value("warehouse_ids").([]int)
	for _, wh := range warehouses {
		ok := false
		for _, a := range allowed {
			if a == wh {
				ok = true
				break
			}
		}
		if !ok {
			return false
		}
	}
	return true
}

func slmCashier(r *http.Request) *int {
	if v := r.Context().Value("user_id"); v != nil {
		if id, ok := v.(int); ok {
			return &id
		}
	}
	return nil
}

func slmLoadHeader(q slmQuerier, saleID int64, lock bool) (*slmHeader, error) {
	hint := ""
	if lock {
		hint = " WITH (UPDLOCK, HOLDLOCK)"
	}
	var h slmHeader
	var wh, cust sql.NullInt64
	var notes, method, date sql.NullString
	err := q.QueryRow(`
		SELECT id, invoice_number, CONVERT(VARCHAR(10), invoice_date, 23), warehouse_id, customer_id,
		       payment_method, CAST(ISNULL(subtotal,0) AS FLOAT), CAST(ISNULL(discount_total,0) AS FLOAT),
		       CAST(ISNULL(total_amount,0) AS FLOAT), CAST(ISNULL(amount_received,0) AS FLOAT),
		       CAST(ISNULL(outstanding_amount,0) AS FLOAT), notes
		FROM casherSales`+hint+`
		WHERE id = @p1 AND is_deleted = 0`, saleID,
	).Scan(&h.ID, &h.Invoice, &date, &wh, &cust, &method, &h.Subtotal, &h.Discount,
		&h.Total, &h.Received, &h.Outstanding, &notes)
	if err == sql.ErrNoRows {
		return nil, slmFailf(http.StatusNotFound, "القائمة غير موجودة أو تم حذفها مسبقاً.")
	}
	if err != nil {
		return nil, err
	}
	h.Date = date.String
	h.Method = method.String
	h.Notes = notes.String
	if wh.Valid {
		h.WarehouseID = int(wh.Int64)
	}
	if cust.Valid {
		v := int(cust.Int64)
		h.CustomerID = &v
	}
	if !strings.HasPrefix(h.Notes, salesListTag) {
		return nil, slmFailf(http.StatusBadRequest, "هذه فاتورة كاشير وليست قائمة بيع. عدّلها أو احذفها من شاشة الكاشير.")
	}
	return &h, nil
}

func slmLoadLines(q slmQuerier, saleID int64) ([]slmLine, error) {
	rows, err := q.Query(`
		SELECT si.id, si.item_id, ISNULL(i.name, N''), ISNULL(i.code, N''), si.packaging_id,
		       ISNULL(u.name, N''), ISNULL(NULLIF(si.packaging_factor, 0), ISNULL(p.factor, 1)),
		       si.quantity, si.unit_price, ISNULL(si.discount, 0), ISNULL(si.line_total, 0), si.notes,si.unit_cost_at_sale
		FROM casherSaleItems si
		LEFT JOIN items i ON i.id = si.item_id
		LEFT JOIN item_packagings p ON p.id = si.packaging_id
		LEFT JOIN Units u ON u.id = p.unit_id
		WHERE si.sale_id = @p1 AND si.is_deleted = 0
		ORDER BY si.id`, saleID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []slmLine
	for rows.Next() {
		var l slmLine
		var notes sql.NullString
		if err := rows.Scan(&l.ID, &l.ItemID, &l.ItemName, &l.ItemCode, &l.PackagingID, &l.UnitName,
			&l.Factor, &l.Qty, &l.Price, &l.Discount, &l.Total, &notes, &l.UnitCost); err != nil {
			return nil, err
		}
		if l.Factor <= 0 {
			l.Factor = 1
		}
		l.Notes = notes.String
		out = append(out, l)
	}
	return out, rows.Err()
}

// ما تحتجزه القائمة فعلياً من كل مخزن/مادة (بالوحدة الأصغر) حسب حركات المخزن
func slmLoadHeld(q slmQuerier, saleID int64) (map[slmKey]*slmHeld, map[int]bool, error) {
	rows, err := q.Query(`
		SELECT warehouse_id, item_id, MIN(packaging_id), CAST(-SUM(quantity_change) AS FLOAT)
		FROM StockMovements
		WHERE reference_id = @p1 AND movement_type IN ('SALE', 'SALE_EDIT')
		GROUP BY warehouse_id, item_id`, saleID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	held := map[slmKey]*slmHeld{}
	seenItems := map[int]bool{}
	for rows.Next() {
		var wh, item int
		var pkg sql.NullInt64
		var base float64
		if err := rows.Scan(&wh, &item, &pkg, &base); err != nil {
			return nil, nil, err
		}
		seenItems[item] = true
		if base > slmStockEps {
			held[slmKey{wh, item}] = &slmHeld{Base: base, Pkg: int(pkg.Int64)}
		}
	}
	return held, seenItems, rows.Err()
}

// يوزّع أسطر القائمة على المخازن التي خُصم منها فعلاً. يرجع عدد الأسطر التي تعذر تحديد مخزنها.
func slmAssignWarehouses(lines []slmLine, held map[slmKey]*slmHeld, seen map[int]bool, headerWH int) int {
	remaining := map[slmKey]float64{}
	for k, v := range held {
		remaining[k] = v.Base
	}
	unresolved := 0
	for i := range lines {
		l := &lines[i]
		need := round4(l.Qty * l.Factor)
		var best *slmKey
		var bestRem float64
		var firstFit *slmKey
		for k, rem := range remaining {
			if k.Item != l.ItemID || rem <= slmStockEps {
				continue
			}
			kk := k
			if rem+slmStockEps >= need && (firstFit == nil || k.WH < firstFit.WH) {
				firstFit = &kk
			}
			if best == nil || rem > bestRem {
				best, bestRem = &kk, rem
			}
		}
		pick := firstFit
		if pick == nil {
			pick = best
		}
		switch {
		case pick != nil:
			l.WH = pick.WH
			remaining[*pick] = math.Max(0, remaining[*pick]-need)
		case !seen[l.ItemID] && headerWH > 0:
			l.WH = headerWH // قائمة قديمة بلا حركات: نعتمد مخزن الرأس
		default:
			l.WH = 0
			unresolved++
		}
	}
	return unresolved
}

// الرصيد المحتجز الفعلي للقائمة (مع احتياط للقوائم القديمة التي لا حركات لها)
func slmEffectiveHeld(lines []slmLine, held map[slmKey]*slmHeld, seen map[int]bool, headerWH int) (map[slmKey]*slmHeld, error) {
	out := map[slmKey]*slmHeld{}
	for k, v := range held {
		c := *v
		out[k] = &c
	}
	for _, l := range lines {
		if seen[l.ItemID] {
			continue
		}
		if headerWH <= 0 {
			return nil, slmFailf(http.StatusConflict, "تعذر تحديد مخزن المادة «%s» لهذه القائمة، لا يمكن تسوية المخزون تلقائياً.", l.ItemName)
		}
		k := slmKey{headerWH, l.ItemID}
		if out[k] == nil {
			out[k] = &slmHeld{Pkg: l.PackagingID}
		}
		out[k].Base += round4(l.Qty * l.Factor)
	}
	return out, nil
}

func slmApplyStock(tx *sql.Tx, wh, item, pkg int, delta float64, saleID int64, invoice, why string, cashier *int) error {
	if math.Abs(delta) < slmStockEps {
		return nil
	}
	var balance float64
	var err error
	if delta > 0 {
		err = tx.QueryRow(`
			UPDATE WarehouseStocks
			SET current_quantity = current_quantity + @p1, updated_at = GETDATE()
			OUTPUT INSERTED.current_quantity
			WHERE warehouse_id = @p2 AND item_id = @p3`, delta, wh, item).Scan(&balance)
		if err == sql.ErrNoRows {
			_, err = tx.Exec(`
				INSERT INTO WarehouseStocks (warehouse_id, item_id, current_quantity, updated_at)
				VALUES (@p1, @p2, @p3, GETDATE())`, wh, item, delta)
			balance = delta
		}
	} else {
		need := -delta
		err = tx.QueryRow(`
			UPDATE WarehouseStocks
			SET current_quantity = current_quantity - @p1, updated_at = GETDATE()
			OUTPUT INSERTED.current_quantity
			WHERE warehouse_id = @p2 AND item_id = @p3`, need, wh, item).Scan(&balance)
		if err == sql.ErrNoRows {
			return slmFailf(http.StatusBadRequest, "المادة (#%d) غير مرتبطة بالمخزن (#%d).", item, wh)
		}
	}
	if err != nil {
		return err
	}
	_, err = tx.Exec(`
		INSERT INTO StockMovements (
			warehouse_id, item_id, packaging_id, movement_type, quantity_change,
			balance_after, reference_id, notes, created_by, created_at
		) VALUES (@p1, @p2, @p3, 'SALE_EDIT', @p4, @p5, @p6, @p7, @p8, GETDATE())`,
		wh, item, pkg, delta, balance, saleID, fmt.Sprintf("%s رقم: %s", why, invoice), cashier)
	return err
}

// صافي أثر القائمة المسجل في دفتر الزبون (مدين/دائن) — قيود SALE و SALE_EDIT فقط
func slmLedgerSums(tx *sql.Tx, saleID int64, customerID int, h *slmHeader) (debit, credit float64, err error) {
	var rows int
	err = tx.QueryRow(`
		SELECT COUNT(*), CAST(ISNULL(SUM(debit),0) AS FLOAT), CAST(ISNULL(SUM(credit),0) AS FLOAT)
		FROM dbo.customerLedger WITH (UPDLOCK, HOLDLOCK)
		WHERE sale_id = @p1 AND customer_id = @p2 AND entry_type IN ('SALE', 'SALE_EDIT')`,
		saleID, customerID).Scan(&rows, &debit, &credit)
	if err != nil {
		return 0, 0, err
	}
	if rows == 0 {
		debit, credit = h.Total, h.Received
	}
	return debit, credit, nil
}

func slmParseID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(strings.TrimSpace(r.URL.Query().Get("id")), 10, 64)
	if err != nil || id <= 0 {
		return 0, slmFailf(http.StatusBadRequest, "معرف القائمة غير صالح.")
	}
	return id, nil
}

func slmPaymentMethod(total, received float64) string {
	out := total - received
	switch {
	case out > moneyEpsilon && received > moneyEpsilon:
		return "partial"
	case out > moneyEpsilon:
		return "credit"
	default:
		return "cash"
	}
}

// SalesListManageHandler: GET / PUT / DELETE على /api/sales/lists/manage?id=N
func SalesListManageHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, err := slmParseID(r)
		if err != nil {
			slmWriteErr(w, err)
			return
		}
		switch r.Method {
		case http.MethodGet:
			slmGet(db, w, r, id)
		case http.MethodPut:
			slmUpdate(db, w, r, id)
		case http.MethodDelete:
			slmDelete(db, w, r, id)
		default:
			slmJSON(w, http.StatusMethodNotAllowed, map[string]interface{}{"success": false, "message": "طريقة الطلب غير مدعومة"})
		}
	}
}

// ----------------------------------------------------------------- GET
func slmGet(db *sql.DB, w http.ResponseWriter, r *http.Request, saleID int64) {
	h, err := slmLoadHeader(db, saleID, false)
	if err != nil {
		slmWriteErr(w, err)
		return
	}
	lines, err := slmLoadLines(db, saleID)
	if err != nil {
		slmWriteErr(w, err)
		return
	}
	held, seen, err := slmLoadHeld(db, saleID)
	if err != nil {
		slmWriteErr(w, err)
		return
	}
	unresolved := slmAssignWarehouses(lines, held, seen, h.WarehouseID)

	whs := []int{}
	for _, l := range lines {
		if l.WH > 0 {
			whs = append(whs, l.WH)
		}
	}
	if h.WarehouseID > 0 {
		whs = append(whs, h.WarehouseID)
	}
	if !slmAllowed(r, whs...) {
		slmWriteErr(w, slmFailf(http.StatusForbidden, "لا تملك صلاحية عرض هذه القائمة."))
		return
	}

	// أثر القائمة الحالي على حساب الزبون (لطرحه من الرصيد السابق أثناء التعديل)
	ledgerOutstanding := h.Outstanding
	if h.CustomerID != nil && *h.CustomerID > 1 {
		var cnt int
		var dr, cr float64
		if e := db.QueryRowContext(r.Context(), `
			SELECT COUNT(*), CAST(ISNULL(SUM(debit),0) AS FLOAT), CAST(ISNULL(SUM(credit),0) AS FLOAT)
			FROM dbo.customerLedger
			WHERE sale_id = @p1 AND customer_id = @p2 AND entry_type IN ('SALE', 'SALE_EDIT')`,
			saleID, *h.CustomerID).Scan(&cnt, &dr, &cr); e == nil && cnt > 0 {
			ledgerOutstanding = dr - cr
		}
	}

	items := make([]map[string]interface{}, 0, len(lines))
	for _, l := range lines {
		items = append(items, map[string]interface{}{
			"sale_item_id": l.ID, "item_id": l.ItemID, "item_name": l.ItemName, "item_code": l.ItemCode,
			"packaging_id": l.PackagingID, "unit_name": l.UnitName, "packaging_factor": l.Factor,
			"warehouse_id": l.WH, "quantity": l.Qty, "unit_price": l.Price, "discount": l.Discount,
			"line_total": l.Total, "notes": l.Notes,
		})
	}

	name := salesListNoteField(h.Notes, "الزبون")
	phone := salesListNoteField(h.Notes, "الهاتف")
	addr := salesListNoteField(h.Notes, "العنوان")
	userNotes := ""
	for _, part := range strings.Split(h.Notes, " | ") {
		if strings.HasPrefix(part, "ملاحظات: ") {
			userNotes = strings.TrimPrefix(part, "ملاحظات: ")
			break
		}
	}

	slmJSON(w, http.StatusOK, map[string]interface{}{
		"success": true,
		"sale": map[string]interface{}{
			"id": h.ID, "invoice_number": h.Invoice, "invoice_date": h.Date,
			"customer_id": h.CustomerID, "customer_name": name, "customer_phone": phone, "customer_address": addr,
			"payment_method": slmPaymentMethod(h.Total, h.Received),
			"subtotal":       h.Subtotal, "discount_total": h.Discount, "total_amount": h.Total,
			"amount_received": h.Received, "outstanding_amount": h.Outstanding,
			"ledger_outstanding":  slmRound2(ledgerOutstanding),
			"header_warehouse_id": h.WarehouseID, "prep_status": salesListNoteField(h.Notes, "حالة التجهيز"),
			"notes_text": userNotes,
		},
		"items":      items,
		"can_edit":   unresolved == 0,
		"unresolved": unresolved,
	})
}

// -------------------------------------------------------------- DELETE
func slmDelete(db *sql.DB, w http.ResponseWriter, r *http.Request, saleID int64) {
	cashier := slmCashier(r)
	tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
	if err != nil {
		slmWriteErr(w, slmFailf(http.StatusInternalServerError, "تعذر بدء معاملة حذف القائمة."))
		return
	}
	defer tx.Rollback()
	if !reserve(w, r, tx) {
		return
	}

	h, err := slmLoadHeader(tx, saleID, true)
	if err != nil {
		slmWriteErr(w, err)
		return
	}
	lines, err := slmLoadLines(tx, saleID)
	if err != nil {
		slmWriteErr(w, err)
		return
	}
	held, seen, err := slmLoadHeld(tx, saleID)
	if err != nil {
		slmWriteErr(w, err)
		return
	}
	eff, err := slmEffectiveHeld(lines, held, seen, h.WarehouseID)
	if err != nil {
		slmWriteErr(w, err)
		return
	}

	whs := []int{}
	for k := range eff {
		whs = append(whs, k.WH)
	}
	if h.WarehouseID > 0 {
		whs = append(whs, h.WarehouseID)
	}
	if !slmAllowed(r, whs...) {
		slmWriteErr(w, slmFailf(http.StatusForbidden, "لا تملك صلاحية حذف قائمة تخص مخزناً خارج صلاحياتك."))
		return
	}

	// 1) تسوية المخزون: إرجاع كل ما خُصم
	keys := make([]slmKey, 0, len(eff))
	for k := range eff {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		if keys[i].WH != keys[j].WH {
			return keys[i].WH < keys[j].WH
		}
		return keys[i].Item < keys[j].Item
	})
	for _, k := range keys {
		v := eff[k]
		if err := slmApplyStock(tx, k.WH, k.Item, v.Pkg, v.Base, saleID, h.Invoice, "حذف قائمة بيع - إرجاع المواد للمخزن", cashier); err != nil {
			slmWriteErr(w, err)
			return
		}
	}

	// 2) إسقاط الدين من حساب الزبون
	var newBalance *float64
	reversed := 0.0
	if h.CustomerID != nil && *h.CustomerID > 1 {
		perm, err := getActivePermanentCustomer(tx, h.CustomerID)
		if err != nil {
			slmWriteErr(w, err)
			return
		}
		if perm != nil {
			dr, cr, err := slmLedgerSums(tx, saleID, perm.ID, h)
			if err != nil {
				slmWriteErr(w, err)
				return
			}
			if dr > moneyEpsilon || cr > moneyEpsilon {
				sid := saleID
				if err := appendLedgerEntry(tx, perm, time.Now(), "SALE_DELETE", &sid, h.Invoice,
					cr, dr, fmt.Sprintf("حذف قائمة بيع رقم %s وإسقاط أثرها من الحساب", h.Invoice), cashier); err != nil {
					slmWriteErr(w, err)
					return
				}
				reversed = dr - cr
			}
			b := perm.Balance
			newBalance = &b
		}
	}

	// 3) الحذف الناعم
	if _, err := tx.Exec(`UPDATE casherSaleItems SET is_deleted = 1, deleted_at = GETDATE()
		WHERE sale_id = @p1 AND is_deleted = 0`, saleID); err != nil {
		slmWriteErr(w, err)
		return
	}
	if _, err := tx.Exec(`UPDATE casherSales SET is_deleted = 1, deleted_at = GETDATE(), deleted_by = @p2
		WHERE id = @p1 AND is_deleted = 0`, saleID, cashier); err != nil {
		slmWriteErr(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		slmWriteErr(w, err)
		return
	}
	slmJSON(w, http.StatusOK, map[string]interface{}{
		"success": true, "message": "تم حذف القائمة وإرجاع موادها للمخزن وإسقاط أثرها من حساب الزبون.",
		"sale_id": saleID, "invoice_number": h.Invoice,
		"debt_reversed": slmRound2(reversed), "new_customer_balance": newBalance,
	})
}

// ----------------------------------------------------------------- PUT
func slmUpdate(db *sql.DB, w http.ResponseWriter, r *http.Request, saleID int64) {
	var req CreateSalesListRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		slmWriteErr(w, slmFailf(http.StatusBadRequest, "بيانات التعديل غير صالحة"))
		return
	}
	if len(req.Items) == 0 {
		slmWriteErr(w, slmFailf(http.StatusBadRequest, "لا يمكن حفظ قائمة فارغة. إن أردت إلغاءها فاستخدم حذف القائمة."))
		return
	}
	date, err := time.Parse("2006-01-02", req.InvoiceDate)
	if err != nil {
		slmWriteErr(w, slmFailf(http.StatusBadRequest, "تاريخ القائمة غير صالح."))
		return
	}
	if req.AmountReceived < 0 || math.IsNaN(req.AmountReceived) || math.IsInf(req.AmountReceived, 0) {
		slmWriteErr(w, slmFailf(http.StatusBadRequest, "المبلغ المدفوع غير صالح."))
		return
	}
	cashier := slmCashier(r)

	tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
	if err != nil {
		slmWriteErr(w, slmFailf(http.StatusInternalServerError, "تعذر بدء معاملة تعديل القائمة."))
		return
	}
	defer tx.Rollback()
	if !reserve(w, r, tx) {
		return
	}

	h, err := slmLoadHeader(tx, saleID, true)
	if err != nil {
		slmWriteErr(w, err)
		return
	}
	oldLines, err := slmLoadLines(tx, saleID)
	if err != nil {
		slmWriteErr(w, err)
		return
	}
	held, seen, err := slmLoadHeld(tx, saleID)
	if err != nil {
		slmWriteErr(w, err)
		return
	}
	oldEff, err := slmEffectiveHeld(oldLines, held, seen, h.WarehouseID)
	if err != nil {
		slmWriteErr(w, err)
		return
	}

	if !checkSale(w, r, tx, req.Items, req.WarehouseID, req.DiscountTotal, req.AmountReceived) {
		return
	}
	// ---- التحقق من الأسطر الجديدة وحساب المجاميع من الخادم
	type newLine struct {
		item, pkg, wh int
		factor        float64
		qty, price    float64
		disc, total   float64
		notes         *string
	}
	factors := map[[2]int]float64{}
	var nl []newLine
	subtotal, discSum := 0.0, 0.0
	newNeed := map[slmKey]*slmHeld{}
	for i, it := range req.Items {
		n := i + 1
		wh := it.WarehouseID
		if wh <= 0 {
			wh = req.WarehouseID
		}
		if wh <= 0 {
			slmWriteErr(w, slmFailf(http.StatusBadRequest, "المخزن غير محدد في السطر %d.", n))
			return
		}
		if it.ItemID == 0 || it.PackagingID == 0 {
			slmWriteErr(w, slmFailf(http.StatusBadRequest, "المادة أو التعبئة غير صالحة في السطر %d.", n))
			return
		}
		bad := func(v float64) bool { return math.IsNaN(v) || math.IsInf(v, 0) }
		if bad(it.Quantity) || bad(it.UnitPrice) || bad(it.Discount) || it.Quantity <= 0 || it.UnitPrice < 0 || it.Discount < 0 {
			slmWriteErr(w, slmFailf(http.StatusBadRequest, "الكمية أو السعر أو الخصم غير صالح في السطر %d.", n))
			return
		}
		fk := [2]int{int(it.PackagingID), int(it.ItemID)}
		f, ok := factors[fk]
		if !ok {
			e := tx.QueryRow(`SELECT factor FROM item_packagings WHERE id = @p1 AND item_id = @p2`,
				it.PackagingID, it.ItemID).Scan(&f)
			if e == sql.ErrNoRows {
				slmWriteErr(w, slmFailf(http.StatusBadRequest, "التعبئة غير مرتبطة بالمادة في السطر %d.", n))
				return
			}
			if e != nil {
				slmWriteErr(w, e)
				return
			}
			if f <= 0 {
				saleJSONError(w, 400, "معامل التعبئة غير صالح")
				return
			}
			factors[fk] = f
		}
		gross := slmRound2(it.Quantity * it.UnitPrice)
		if it.Discount > gross+moneyEpsilon {
			slmWriteErr(w, slmFailf(http.StatusBadRequest, "خصم السطر %d أكبر من إجماليه.", n))
			return
		}
		total := math.Max(0, gross-it.Discount)
		subtotal += gross
		discSum += it.Discount
		nl = append(nl, newLine{int(it.ItemID), int(it.PackagingID), wh, f, it.Quantity, it.UnitPrice, it.Discount, total, it.Notes})
		k := slmKey{wh, int(it.ItemID)}
		if newNeed[k] == nil {
			newNeed[k] = &slmHeld{Pkg: int(it.PackagingID)}
		}
		newNeed[k].Base += round4(it.Quantity * f)
		newNeed[k].Pkg = int(it.PackagingID)
	}
	subtotal, discSum = slmRound2(subtotal), slmRound2(discSum)
	total := slmRound2(math.Max(0, subtotal-discSum))
	received := slmRound2(req.AmountReceived)

	if req.TotalAmount > 0 && math.Abs(req.TotalAmount-total) > 0.011 {
		slmWriteErr(w, slmFailf(http.StatusConflict, "إجمالي القائمة المرسل (%.2f) لا يطابق حساب الخادم (%.2f). أعد المحاولة.", req.TotalAmount, total))
		return
	}

	// ---- اتساق طريقة الدفع مع المبالغ
	outstanding := slmRound2(math.Max(0, total-received))
	method := strings.ToLower(strings.TrimSpace(req.PaymentMethod))
	switch method {
	case "cash":
		if outstanding > moneyEpsilon {
			slmWriteErr(w, slmFailf(http.StatusBadRequest, "الدفع نقدي لكن المدفوع أقل من الإجمالي. اختر جزئي أو آجل."))
			return
		}
	case "credit":
		if received > moneyEpsilon {
			slmWriteErr(w, slmFailf(http.StatusBadRequest, "الدفع آجل لكن هناك مبلغ مدفوع. اختر جزئي أو نقدي."))
			return
		}
		if total <= moneyEpsilon {
			slmWriteErr(w, slmFailf(http.StatusBadRequest, "لا يمكن تسجيل قائمة آجلة بإجمالي صفر."))
			return
		}
	case "partial":
		if received <= moneyEpsilon || outstanding <= moneyEpsilon {
			slmWriteErr(w, slmFailf(http.StatusBadRequest, "الدفع الجزئي يتطلب مدفوعاً أكبر من صفر وأقل من الإجمالي."))
			return
		}
	default:
		method = slmPaymentMethod(total, received)
	}

	// ---- الزبون
	oldPerm, err := getActivePermanentCustomer(tx, h.CustomerID)
	if err != nil {
		slmWriteErr(w, err)
		return
	}
	newPerm, err := resolvePermanentCustomer(tx, req.CustomerID, req.ConvertToPermanent, date)
	if err != nil {
		if err == sql.ErrNoRows {
			slmWriteErr(w, slmFailf(http.StatusBadRequest, "الزبون المحدد غير موجود."))
			return
		}
		slmWriteErr(w, err)
		return
	}
	if newPerm == nil && outstanding > moneyEpsilon {
		slmWriteErr(w, slmFailf(http.StatusBadRequest, "لا يمكن تسجيل مبلغ متبقٍ (آجل أو جزئي) لزبون غير دائم."))
		return
	}
	headerReceived := received
	if newPerm == nil && received > total {
		headerReceived = total
	}

	// ---- صلاحية المخازن (القديمة والجديدة)
	whs := []int{}
	for k := range oldEff {
		whs = append(whs, k.WH)
	}
	for k := range newNeed {
		whs = append(whs, k.WH)
	}
	if !slmAllowed(r, whs...) {
		slmWriteErr(w, slmFailf(http.StatusForbidden, "لا تملك صلاحية تعديل هذه القائمة أو أحد مخازنها."))
		return
	}

	// ---- تسوية فرق المخزون (بترتيب ثابت لتفادي التشابك)
	all := map[slmKey]bool{}
	for k := range oldEff {
		all[k] = true
	}
	for k := range newNeed {
		all[k] = true
	}
	keys := make([]slmKey, 0, len(all))
	for k := range all {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		if keys[i].WH != keys[j].WH {
			return keys[i].WH < keys[j].WH
		}
		return keys[i].Item < keys[j].Item
	})
	// الإرجاعات أولاً ثم الخصومات
	for pass := 0; pass < 2; pass++ {
		for _, k := range keys {
			var oldBase, newBase float64
			pkg := 0
			if v := oldEff[k]; v != nil {
				oldBase, pkg = v.Base, v.Pkg
			}
			if v := newNeed[k]; v != nil {
				newBase, pkg = v.Base, v.Pkg
			}
			change := oldBase - newBase // موجب = إرجاع للمخزن
			if (pass == 0) != (change > 0) {
				continue
			}
			if err := slmApplyStock(tx, k.WH, k.Item, pkg, change, saleID, h.Invoice, "تعديل قائمة بيع - تسوية فرق المخزون", cashier); err != nil {
				slmWriteErr(w, err)
				return
			}
		}
	}

	// ---- التسوية المالية
	var newBalance *float64
	sid := saleID
	sameCustomer := oldPerm != nil && newPerm != nil && oldPerm.ID == newPerm.ID
	if sameCustomer {
		dr0, cr0, err := slmLedgerSums(tx, saleID, newPerm.ID, h)
		if err != nil {
			slmWriteErr(w, err)
			return
		}
		delta := (total - received) - (dr0 - cr0)
		if math.Abs(delta) > moneyEpsilon {
			debit, credit := 0.0, 0.0
			if delta > 0 {
				debit = delta
			} else {
				credit = -delta
			}
			if err := appendLedgerEntry(tx, newPerm, date, "SALE_EDIT", &sid, h.Invoice, debit, credit,
				fmt.Sprintf("تعديل قائمة بيع رقم %s (تسوية الفرق)", h.Invoice), cashier); err != nil {
				slmWriteErr(w, err)
				return
			}
		}
	} else {
		if oldPerm != nil {
			dr0, cr0, err := slmLedgerSums(tx, saleID, oldPerm.ID, h)
			if err != nil {
				slmWriteErr(w, err)
				return
			}
			if dr0 > moneyEpsilon || cr0 > moneyEpsilon {
				if err := appendLedgerEntry(tx, oldPerm, date, "SALE_EDIT", &sid, h.Invoice, cr0, dr0,
					fmt.Sprintf("نقل قائمة رقم %s إلى زبون آخر - إسقاط أثرها من هذا الحساب", h.Invoice), cashier); err != nil {
					slmWriteErr(w, err)
					return
				}
			}
		}
		if newPerm != nil {
			if err := appendLedgerEntry(tx, newPerm, date, "SALE_EDIT", &sid, h.Invoice, total, received,
				fmt.Sprintf("ترحيل قائمة بيع معدّلة رقم %s إلى الحساب", h.Invoice), cashier); err != nil {
				slmWriteErr(w, err)
				return
			}
		}
	}
	if newPerm != nil {
		b := newPerm.Balance
		newBalance = &b
	}

	// ---- الرأس والأسطر
	if strings.TrimSpace(req.PrepStatus) == "" {
		req.PrepStatus = salesListNoteField(h.Notes, "حالة التجهيز")
	}
	notes := buildSalesListNotes(req)
	if _, err := tx.Exec(`
		UPDATE casherSales
		SET invoice_date = @p1, customer_id = @p2, payment_method = @p3, subtotal = @p4,
		    discount_total = @p5, total_amount = @p6, amount_received = @p7,
		    outstanding_amount = @p8, notes = @p9
		WHERE id = @p10 AND is_deleted = 0`,
		date, req.CustomerID, method, subtotal, discSum, total, headerReceived, outstanding, notes, saleID); err != nil {
		slmWriteErr(w, err)
		return
	}
	if _, err := tx.Exec(`UPDATE casherSaleItems SET is_deleted = 1, deleted_at = GETDATE()
		WHERE sale_id = @p1 AND is_deleted = 0`, saleID); err != nil {
		slmWriteErr(w, err)
		return
	}
	costs := map[int]sql.NullFloat64{}
	for _, previous := range oldLines {
		costs[previous.PackagingID] = previous.UnitCost
	}
	for _, l := range nl {
		if _, err := tx.Exec(`
			INSERT INTO casherSaleItems (sale_id, item_id, packaging_id, quantity, unit_price, discount,
				line_total, notes, is_deleted, packaging_factor, unit_cost_at_sale)
			VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, 0, @p9, COALESCE(@p10,(SELECT COALESCE(NULLIF(cost_price,0),purchase_price,0) FROM dbo.item_packagings WHERE id=@p3 AND item_id=@p2)))`,
			saleID, l.item, l.pkg, l.qty, l.price, l.disc, l.total, l.notes, l.factor, costs[l.pkg]); err != nil {
			slmWriteErr(w, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		slmWriteErr(w, err)
		return
	}
	slmJSON(w, http.StatusOK, map[string]interface{}{
		"success": true, "message": "تم تعديل القائمة وتسوية المخزون وحساب الزبون بنجاح.",
		"sale_id": saleID, "invoice_number": h.Invoice, "total_amount": total,
		"amount_received": headerReceived, "outstanding_amount": outstanding,
		"payment_method": method, "new_customer_balance": newBalance,
	})
}
