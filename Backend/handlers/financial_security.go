package handlers

import (
	"bytes"
	"context"
	"database/sql"
	"math"
	"net/http"
	"regexp"
	"strings"
)

type operationHash struct{}

func WithFingerprint(r *http.Request, h []byte) *http.Request {
	return r.WithContext(context.WithValue(r.Context(), operationHash{}, h))
}

var operationID = regexp.MustCompile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")

// The reservation commits or rolls back with the business transaction, even if
// the process stops before sending the response. Never replay a stale receipt.
func reserve(w http.ResponseWriter, r *http.Request, tx *sql.Tx) bool {
	id := r.Header.Get("Idempotency-Key")
	hash, _ := r.Context().Value(operationHash{}).([]byte)
	user, _ := r.Context().Value("user_id").(int)
	if !operationID.MatchString(id) || len(hash) != 32 || user <= 0 {
		saleJSONError(w, 400, "معرّف العملية غير صالح. حدّث التطبيق.")
		return false
	}
	var old []byte
	err := tx.QueryRowContext(r.Context(), `SELECT fingerprint FROM dbo.AxonOperations WITH (UPDLOCK,HOLDLOCK)
 WHERE user_id=@p1 AND operation_id=@p2`, user, id).Scan(&old)
	if err == nil {
		msg := "تعارض معرّف العملية"
		if bytes.Equal(hash, old) {
			msg = "تم تنفيذ العملية مسبقاً. تحقق من السجل قبل إدخال عملية جديدة."
		}
		writeAuthJSON(w, 409, map[string]any{"success": false, "message": msg, "code": "OPERATION_EXISTS"})
		return false
	}
	if err != sql.ErrNoRows {
		w.WriteHeader(500)
		return false
	}
	_, err = tx.ExecContext(r.Context(), "INSERT dbo.AxonOperations(user_id,operation_id,fingerprint) VALUES(@p1,@p2,@p3)", user, id, hash)
	if err != nil {
		w.WriteHeader(500)
		return false
	}
	return true
}

func calculateSale(lines []SaleItemRequest, discount float64, list bool) (float64, float64, bool) {
	if len(lines) == 0 || len(lines) > 1000 || discount < 0 || math.IsNaN(discount) {
		return 0, 0, false
	}
	subtotal, lineDiscount := 0.0, 0.0
	for i := range lines {
		l := &lines[i]
		if l.UnitPrice >= 1e14 || l.ItemID == 0 || l.PackagingID == 0 || l.Quantity <= 0 || l.Quantity > 1e10 || l.UnitPrice < 0 || l.Discount < 0 {
			return 0, 0, false
		}
		gross := round4(l.Quantity * l.UnitPrice)
		if list {
			gross = slmRound2(l.Quantity * l.UnitPrice)
		}
		if l.Discount > gross+moneyEpsilon || math.IsNaN(gross) || math.IsInf(gross, 0) {
			return 0, 0, false
		}
		l.LineTotal = round4(math.Max(0, gross-l.Discount))
		subtotal = round4(subtotal + gross)
		lineDiscount += l.Discount
	}
	if list {
		subtotal = slmRound2(subtotal)
	}
	if subtotal >= 1e14 || discount+moneyEpsilon < lineDiscount || discount > subtotal+moneyEpsilon {
		return 0, 0, false
	}
	return subtotal, round4(math.Max(0, subtotal-discount)), true
}

func checkSale(w http.ResponseWriter, r *http.Request, tx *sql.Tx, lines []SaleItemRequest, headerWH int, discount, received float64) bool {
	if len(lines) == 0 || len(lines) > 1000 || received < 0 || !decimal4(received) || !decimal4(discount) || headerWH < 0 {
		saleJSONError(w, 400, "بيانات الفاتورة غير صالحة")
		return false
	}
	if headerWH > 0 && !hasWarehouseAccess(r, headerWH) {
		forbidWarehouse(w)
		return false
	}
	if discount > 0 && !grant(r, "APPLY_DISCOUNT") {
		saleJSONError(w, 403, "لا تملك صلاحية الخصم")
		return false
	}
	for _, line := range lines {
		wh := line.WarehouseID
		if wh == 0 {
			wh = headerWH
		}
		if wh <= 0 || !hasWarehouseAccess(r, wh) {
			forbidWarehouse(w)
			return false
		}
		if line.Discount > 0 && !grant(r, "APPLY_DISCOUNT") {
			saleJSONError(w, 403, "لا تملك صلاحية الخصم")
			return false
		}
		if line.ItemID == 0 || line.PackagingID == 0 || line.ItemID > 2147483647 || line.PackagingID > 2147483647 || !decimal4(line.Quantity) || !decimal4(line.UnitPrice) || !decimal4(line.Discount) || line.Quantity*line.UnitPrice >= 1e14 || line.Notes != nil && !fits(*line.Notes, 500) {
			saleJSONError(w, 400, "راجع المادة والكمية والسعر والخصم. الدقة القصوى أربع منازل عشرية")
			return false
		}
		var price, factor float64
		err := tx.QueryRowContext(r.Context(), `SELECT p.sell_price,p.factor FROM dbo.item_packagings p
 JOIN dbo.items i WITH(HOLDLOCK) ON i.id=p.item_id AND i.is_active=1 AND i.is_deleted=0
 JOIN dbo.Warehouses w WITH(HOLDLOCK) ON w.id=@p3 AND w.is_active=1 AND w.is_deleted=0
 WHERE p.item_id=@p1 AND p.id=@p2 AND (i.warehouse_id=w.id OR EXISTS(SELECT 1 FROM WarehouseStocks ws WHERE ws.item_id=i.id AND ws.warehouse_id=w.id))`, line.ItemID, line.PackagingID, wh).Scan(&price, &factor)
		if err != nil && err != sql.ErrNoRows {
			w.WriteHeader(500)
			return false
		}
		if err != nil || factor <= 0 || round4(line.Quantity*factor) <= 0 || line.Quantity*factor >= 1e14 {
			saleJSONError(w, 400, "المادة أو التعبئة أو الكمية غير متاحة في المخزن المحدد")
			return false
		}
		if !grant(r, "CHANGE_SALE_PRICE") {
			if math.Abs(line.UnitPrice-price) > moneyEpsilon {
				saleJSONError(w, 403, "لا تملك صلاحية تعديل سعر البيع")
				return false
			}
		}
	}
	return true
}

// Reports bind the authenticated user as a named parameter. A mixed invoice
// must be wholly visible, even when its header lacks a warehouse.
const saleScope = ` AND (@scopeUser=0 OR (
 (s.warehouse_id IS NULL OR EXISTS(SELECT 1 FROM UserWarehouses a JOIN Warehouses aw ON aw.id=a.warehouse_id WHERE a.user_id=@scopeUser AND a.warehouse_id=s.warehouse_id AND aw.is_active=1 AND aw.is_deleted=0))
 AND (s.warehouse_id IS NOT NULL OR EXISTS(SELECT 1 FROM StockMovements m WHERE m.reference_id=s.id AND m.movement_type IN ('SALE','SALE_EDIT')))
 AND NOT EXISTS(SELECT 1 FROM StockMovements m WHERE m.reference_id=s.id AND m.movement_type IN ('SALE','SALE_EDIT')
 AND NOT EXISTS(SELECT 1 FROM UserWarehouses a JOIN Warehouses aw ON aw.id=a.warehouse_id WHERE a.user_id=@scopeUser AND a.warehouse_id=m.warehouse_id AND aw.is_active=1 AND aw.is_deleted=0))
 )) `

func scopeUser(r *http.Request) sql.NamedArg {
	if admin(r) {
		return sql.Named("scopeUser", 0)
	}
	return sql.Named("scopeUser", r.Context().Value("user_id").(int))
}
func saleNotesAllowed(notes *string) bool {
	return notes == nil || !strings.HasPrefix(strings.TrimSpace(*notes), salesListTag)
}
