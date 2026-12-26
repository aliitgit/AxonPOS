package handlers

import (
	"database/sql"
	"encoding/json"
	"log"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"casher/models"
	"context"
)

// ItemHandler يتعامل مع كافة عمليات المواد والمنتجات
type ItemHandler struct {
	DB *sql.DB
}

func NewItemHandler(db *sql.DB) *ItemHandler {
	return &ItemHandler{DB: db}
}

// ملاحظة التصميم:
//   - items.warehouse_id يحدد نطاق صلاحية المادة (ولا يُترك NULL أبداً)، والرصيد الفعلي في WarehouseStocks
//     بالوحدة الصغرى المطلقة (قطعة).
//   - item_packagings.factor مطلق دائماً (عدد القطع الصغرى في التعبئة): كرتون=144، باكيت=12، قطعة=1.
//   - item_packagings.qty_per_parent نسبي (للعرض في شاشة المادة فقط): كرتون=1، باكيت=12، قطعة=12.
//   - الواجهة ترسل factor نسبياً، ويتحول إلى مطلق مرة واحدة عند الحفظ في normalizePackagings.
//   - التعبئات والمخزن لا يُعدَّلان بعد الإنشاء (يتم حذف المادة وإعادة إضافتها).

// قاعدة الاستعلام المشتركة بين قائمة المواد وتفاصيل المادة الواحدة
const itemSelectBase = `
	SELECT
		i.id, i.name, i.category_id, c.name AS category_name,
		i.supplier_id, s.name AS supplier_name,
		i.warehouse_id, w.name AS warehouse_name,
		i.is_active, ISNULL(i.is_favorite, 0) AS is_favorite, i.is_deleted, i.created_at, i.code, i.notes,
		ISNULL(ws.current_quantity, 0) AS current_quantity
	FROM items i
	LEFT JOIN Categories c ON i.category_id = c.id
	LEFT JOIN Suppliers s ON i.supplier_id = s.id
	LEFT JOIN Warehouses w ON i.warehouse_id = w.id
	LEFT JOIN WarehouseStocks ws ON ws.item_id = i.id AND ws.warehouse_id = i.warehouse_id
	WHERE i.is_deleted = 0
`

type rowScanner interface {
	Scan(dest ...interface{}) error
}

// scanItem يقرأ صفاً واحداً ويكمّله بالأكواد والتعبئات والرصيد الفعلي
func (h *ItemHandler) scanItem(sc rowScanner) (models.Item, error) {
	var item models.Item
	var catName, suppName, wareName, codeVal sql.NullString
	var warehouseID sql.NullInt64
	var currentQty float64

	err := sc.Scan(
		&item.ID,
		&item.Name,
		&item.CategoryID,
		&catName,
		&item.SupplierID,
		&suppName,
		&warehouseID,
		&wareName,
		&item.IsActive,
		&item.IsFavorite,
		&item.IsDeleted,
		&item.CreatedAt,
		&codeVal, &item.Notes,
		&currentQty,
	)
	if err != nil {
		return item, err
	}

	if catName.Valid {
		item.CategoryName = &catName.String
	}
	if suppName.Valid {
		item.SupplierName = &suppName.String
	}
	if wareName.Valid {
		item.WarehouseName = &wareName.String
	}
	if warehouseID.Valid {
		idVal := int(warehouseID.Int64)
		item.WarehouseID = &idVal
	}
	if codeVal.Valid {
		item.Code = codeVal.String
	}

	item.Quantity = currentQty
	return item, nil
}

// fillPackagingStock تحسب الرصيد المتوفر لكل تعبئة من الرصيد الأساسي (بالقطعة الصغرى):
// الرصيد بهذه التعبئة = الرصيد الأساسي ÷ المعامل المطلق لهذه التعبئة (عدد صحيح كامل).
// هذا هو المكان الوحيد الذي تُحسب فيه هذه الأرقام؛ الواجهة تعرضها فقط.
func fillPackagingStock(packagings []models.ItemPackaging, baseQty float64) {
	for i := range packagings {
		f := packagings[i].Factor
		if f <= 0 {
			f = 1
		}
		if f == 1 {
			packagings[i].AvailableQuantity = baseQty // الوحدة الصغرى: الرصيد كما هو (قد يحوي كسوراً)
			continue
		}
		packagings[i].AvailableQuantity = math.Floor(baseQty/f + 1e-9)
	}
}

// normalizePackagings تحوّل المعاملات القادمة من الواجهة (كل تعبئة نسبةً للتي فوقها)
// إلى معاملات مطلقة بالنسبة للقطعة الصغرى، وتحفظ النسبي في QtyPerParent.
// تُنفَّذ مرة واحدة عند الحفظ فقط. التعبئة الكبرى تُثبَّت نسبتها على 1.
func normalizePackagings(in []models.PackagingDTO) []models.PackagingDTO {
	out := make([]models.PackagingDTO, len(in))
	copy(out, in)
	sort.Slice(out, func(i, j int) bool { return out[i].TierLevel < out[j].TierLevel })

	mult := 1.0
	for i := len(out) - 1; i >= 0; i-- {
		rel := out[i].Factor
		if rel <= 0 || i == 0 {
			rel = 1
		}
		out[i].QtyPerParent = rel
		out[i].Factor = mult // المعامل المطلق
		mult *= rel
	}
	return out
}

// calculateTotalBaseQuantity يحسب الرصيد الافتتاحي بالوحدة الصغرى المطلقة.
// الكميات في التعبئات تمثل نفس الرصيد بصيغ مكافئة، فنأخذ أعلى تعبئة (أقل tier_level)
// أُدخلت فيها كمية ونضربها بمعاملها المطلق. يجب استدعاؤها بعد normalizePackagings.
func calculateTotalBaseQuantity(packagings []models.PackagingDTO) float64 {
	best := -1
	for i, p := range packagings {
		if p.OpeningQuantity > 0 && (best == -1 || p.TierLevel < packagings[best].TierLevel) {
			best = i
		}
	}
	if best == -1 {
		return 0
	}
	f := packagings[best].Factor
	if f <= 0 {
		f = 1
	}
	return packagings[best].OpeningQuantity * f
}

// GetItems جلب قائمة المواد مع الأكواد والتعبئات مع مراعاة صلاحيات المخازن
func (h *ItemHandler) GetItems(w http.ResponseWriter, r *http.Request) {
	query := itemSelectBase + itemScope + ` AND (@cursor=0 OR i.id<@cursor) ORDER BY i.id DESC OFFSET 0 ROWS FETCH NEXT 201 ROWS ONLY`
	cursor, _ := strconv.Atoi(r.URL.Query().Get("cursor"))
	rows, err := h.DB.QueryContext(r.Context(), query, scopeUser(r), sql.Named("cursor", cursor))

	if err != nil {
		http.Error(w, "فشل في جلب المواد", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	items := []models.Item{}
	for rows.Next() {
		item, err := h.scanItem(rows)
		if err != nil {
			http.Error(w, "خطأ أثناء قراءة بيانات المواد", http.StatusInternalServerError)
			return
		}
		items = append(items, item)
	}
	if rows.Err() != nil {
		w.WriteHeader(500)
		return
	}
	// Release the parent cursor before fetching the related packaging records.
	var cursorNext int
	if len(items) > 200 {
		items = items[:200]
		cursorNext = items[len(items)-1].ID
	}
	for i := range items {
		h.enrichItem(r, &items[i])
		if r.Context().Err() != nil {
			w.WriteHeader(503)
			return
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"items":   items, "next_cursor": cursorNext,
	})
}

// GetItem جلب مادة واحدة بتفاصيلها الكاملة
func (h *ItemHandler) GetItem(w http.ResponseWriter, r *http.Request) {
	itemID, err := strconv.Atoi(r.URL.Query().Get("id"))
	if err != nil || itemID <= 0 {
		http.Error(w, "معرف المادة غير صالح", http.StatusBadRequest)
		return
	}

	item, err := h.scanItem(h.DB.QueryRowContext(r.Context(), itemSelectBase+` AND i.id = @p1`+itemScope, itemID, scopeUser(r)))
	if err != nil {
		if err == sql.ErrNoRows {
			http.Error(w, "المادة غير موجودة", http.StatusNotFound)
			return
		}
		http.Error(w, "فشل جلب المادة", http.StatusInternalServerError)
		return
	}

	h.enrichItem(r, &item)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"item":    item,
	})
}

func (h *ItemHandler) enrichItem(r *http.Request, item *models.Item) {
	item.Codes = h.getItemCodes(r.Context(), item.ID)
	item.Packagings = h.getItemPackagings(r.Context(), item.ID)
	restrictCosts(r, item.Packagings)
	fillPackagingStock(item.Packagings, item.Quantity)
}
func restrictCosts(r *http.Request, pkgs []models.ItemPackaging) {
	if grant(r, "VIEW_ITEMS") || grant(r, "ADD_ITEMS") || grant(r, "EDIT_ITEMS") || grant(r, "EDITE_ITEMS") || grant(r, "VIEW_PROFIT_REPORT") {
		return
	}
	for i := range pkgs {
		pkgs[i].PurchasePrice = 0
		pkgs[i].CostPrice = 0
	}
}

// insertPackagings يُدخل التعبئات (بعد normalizePackagings) ويحسب التكلفة تلقائياً ويحفظ باركوداتها
func insertPackagings(tx *sql.Tx, itemID int, packagings []models.PackagingDTO) error {
	// تكلفة القطعة الصغرى = سعر شراء أول تعبئة مُدخل لها سعر ÷ معاملها المطلق
	var unitCost float64
	for _, p := range packagings {
		if p.PurchasePrice > 0 {
			f := p.Factor
			if f <= 0 {
				f = 1
			}
			unitCost = p.PurchasePrice / f
			break
		}
	}

	for _, pkg := range packagings {
		factor := pkg.Factor
		if factor <= 0 {
			factor = 1
		}
		qtyPerParent := pkg.QtyPerParent
		if qtyPerParent <= 0 {
			qtyPerParent = 1
		}
		costPrice := unitCost * factor

		var packagingID int
		err := tx.QueryRow(`
			INSERT INTO item_packagings
				(item_id, tier_level, unit_id, factor, qty_per_parent, purchase_price, cost_price, sell_price, is_default_sale, opening_quantity)
			OUTPUT INSERTED.id
			VALUES
				(@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10)`,
			itemID, pkg.TierLevel, pkg.UnitID, factor, qtyPerParent, pkg.PurchasePrice,
			costPrice, pkg.SellPrice, pkg.IsDefaultSale, pkg.OpeningQuantity,
		).Scan(&packagingID)
		if err != nil {
			return err
		}

		for _, codeVal := range pkg.Barcodes {
			codeVal = strings.TrimSpace(codeVal)
			if codeVal == "" {
				continue
			}
			if _, err = tx.Exec(`
				INSERT INTO item_codes (item_id, packaging_id, code_value, code_type)
				VALUES (@p1, @p2, @p3, 'PACKAGING')`,
				itemID, packagingID, codeVal,
			); err != nil {
				return err
			}
		}
	}
	return nil
}

// CreateItem إضافة مادة جديدة مع أكوادها وتعبئاتها وتسجيل رصيدها الفعلي وحركة الافتتاح
func (h *ItemHandler) CreateItem(w http.ResponseWriter, r *http.Request) {
	var req models.CreateItemRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		sendJSONError(w, "بيانات غير صالحة", http.StatusBadRequest)
		return
	}

	if !validPackagingInput(req) {
		sendJSONError(w, "بيانات التعبئة أو السعر غير صالحة", 400)
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || !fits(req.Name, 150) {
		sendJSONError(w, "أدخل اسم المادة بحد أقصى 150 حرفاً", http.StatusBadRequest)
		return
	}
	if len(req.Packagings) == 0 {
		sendJSONError(w, "يجب تعريف تعبئة واحدة على الأقل", http.StatusBadRequest)
		return
	}

	// تحويل المعاملات النسبية القادمة من الواجهة إلى مطلقة (مرة واحدة)
	for _, p := range req.Packagings {
		if p.TierLevel > 1 && p.Factor <= 0 {
			sendJSONError(w, "معامل التعبئة يجب أن يكون موجباً", 400)
			return
		}
	}
	req.Packagings = normalizePackagings(req.Packagings)
	for _, p := range req.Packagings {
		if p.Factor > 1e12 || p.Factor <= 0 {
			sendJSONError(w, "معامل التعبئة غير صالح", 400)
			return
		}
	}

	// كود المادة: الفارغ يُحفظ NULL حتى لا يتعارض مع قيد الفرادة
	var codeParam interface{}
	if c := strings.TrimSpace(req.Code); c != "" {
		codeParam = c
	}

	if req.WarehouseID == nil || *req.WarehouseID <= 0 {
		sendJSONError(w, "اختر مخزناً صالحاً", 400)
		return
	}
	warehouseID := *req.WarehouseID
	if !hasWarehouseAccess(r, warehouseID) {
		forbidWarehouse(w)
		return
	}
	userID, _ := r.Context().Value("user_id").(int)

	tx, err := h.DB.BeginTx(r.Context(), nil)
	if err != nil {
		sendJSONError(w, "فشل بدء معاملة قاعدة البيانات", http.StatusInternalServerError)
		return
	}
	defer tx.Rollback()

	if !validateItemReferences(w, tx, req, warehouseID) {
		return
	}
	var itemID int
	err = tx.QueryRow(`
		INSERT INTO items (name, category_id, supplier_id, warehouse_id, code, is_active, is_favorite, is_deleted, created_at, notes)
		OUTPUT INSERTED.id
		VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, 0, GETDATE(), @p8)`,
		req.Name, req.CategoryID, req.SupplierID, warehouseID, codeParam, req.IsActive, req.IsFavorite, req.Notes).Scan(&itemID)
	if err != nil {
		handleDBError(w, err)
		return
	}

	// الأكواد الإضافية للمادة
	for _, code := range req.Codes {
		code = strings.TrimSpace(code)
		if code == "" {
			continue
		}
		if _, err := tx.Exec(`INSERT INTO item_codes (item_id, code_value, code_type) VALUES (@p1, @p2, 'PRIMARY')`, itemID, code); err != nil {
			handleDBError(w, err)
			return
		}
	}

	// التعبئات وباركوداتها
	if err := insertPackagings(tx, itemID, req.Packagings); err != nil {
		handleDBError(w, err)
		return
	}

	// الرصيد الفعلي بالوحدة الصغرى المطلقة + حركة OPENING
	totalBaseQty := round4(calculateTotalBaseQuantity(req.Packagings))

	if _, err = tx.Exec(`
		INSERT INTO WarehouseStocks (warehouse_id, item_id, current_quantity, updated_at)
		VALUES (@p1, @p2, @p3, GETDATE())`,
		warehouseID, itemID, totalBaseQty,
	); err != nil {
		handleDBError(w, err)
		return
	}

	if totalBaseQty > 0 {
		var createdBy interface{}
		if userID > 0 {
			createdBy = userID
		}
		if _, err = tx.Exec(`
			INSERT INTO StockMovements (warehouse_id, item_id, movement_type, quantity_change, balance_after, notes, created_by, created_at)
			VALUES (@p1, @p2, 'OPENING', @p3, @p3, N'رصيد افتتاحي عند إنشاء المادة', @p4, GETDATE())`,
			warehouseID, itemID, totalBaseQty, createdBy,
		); err != nil {
			handleDBError(w, err)
			return
		}
	}

	if err := tx.Commit(); err != nil {
		handleDBError(w, err)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success":          true,
		"message":          "تمت إضافة المادة وتعبئاتها ورصيدها المخزني بنجاح",
		"item_id":          itemID,
		"initial_quantity": totalBaseQty,
	})
}

// recalcPackagingCosts يعيد حساب cost_price لكل تعبئات المادة بعد تغيير أسعار الشراء
func recalcPackagingCosts(tx *sql.Tx, itemID int) error {
	type pk struct {
		id               int
		factor, purchase float64
	}
	rows, err := tx.Query(`SELECT id, ISNULL(factor,1), ISNULL(purchase_price,0) FROM item_packagings WHERE item_id = @p1 ORDER BY tier_level`, itemID)
	if err != nil {
		return err
	}
	var list []pk
	for rows.Next() {
		var x pk
		if err := rows.Scan(&x.id, &x.factor, &x.purchase); err != nil {
			rows.Close()
			return err
		}
		list = append(list, x)
	}
	rows.Close()

	var unitCost float64
	for _, x := range list {
		if x.purchase > 0 && x.factor > 0 {
			unitCost = x.purchase / x.factor
			break
		}
	}
	for _, x := range list {
		if _, err := tx.Exec(`UPDATE item_packagings SET cost_price = @p1 WHERE id = @p2`, unitCost*x.factor, x.id); err != nil {
			return err
		}
	}
	return nil
}

// UpdateItem يعدّل البيانات الأساسية والأكواد وأسعار/باركودات التعبئات الموجودة، ويسمح بتعديل الرصيد مباشرة.
// الوحدات والمعاملات والمخزن غير قابلة للتعديل (يتم حذف المادة وإعادة إضافتها).
func (h *ItemHandler) UpdateItem(w http.ResponseWriter, r *http.Request) {
	itemID, err := strconv.Atoi(r.URL.Query().Get("id"))
	if err != nil || itemID <= 0 {
		sendJSONError(w, "معرف المادة غير صالح", http.StatusBadRequest)
		return
	}

	var req models.CreateItemRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		sendJSONError(w, "بيانات غير صالحة", http.StatusBadRequest)
		return
	}
	if !validPackagingInput(req) {
		sendJSONError(w, "بيانات التعبئة أو السعر غير صالحة", 400)
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || !fits(req.Name, 150) {
		sendJSONError(w, "أدخل اسم المادة بحد أقصى 150 حرفاً", http.StatusBadRequest)
		return
	}

	var codeParam interface{}
	if c := strings.TrimSpace(req.Code); c != "" {
		codeParam = c
	}

	tx, err := h.DB.BeginTx(r.Context(), nil)
	if err != nil {
		sendJSONError(w, "فشل بدء معاملة قاعدة البيانات", http.StatusInternalServerError)
		return
	}
	defer tx.Rollback()
	if !lockItem(w, r, tx, itemID) {
		return
	}
	if !validateItemReferences(w, tx, req, 0) {
		return
	}
	if req.SetStock != nil && !grant(r, "STOCK_COUNT") {
		forbidWarehouse(w)
		return
	}
	res, err := tx.Exec(`
		UPDATE items
		SET name = @p1, category_id = @p2, supplier_id = @p3, code = @p4, is_active = @p5, is_favorite = @p6, notes=COALESCE(@p8,notes)
		WHERE id = @p7 AND is_deleted = 0`,
		req.Name, req.CategoryID, req.SupplierID, codeParam, req.IsActive, req.IsFavorite, itemID, req.Notes)
	if err != nil {
		handleDBError(w, err)
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		sendJSONError(w, "المادة غير موجودة", http.StatusNotFound)
		return
	}

	// الأكواد الإضافية فقط (باركودات التعبئات تبقى كما هي)
	if _, err = tx.Exec(`DELETE FROM item_codes WHERE item_id = @p1 AND code_type = 'PRIMARY'`, itemID); err != nil {
		handleDBError(w, err)
		return
	}
	if c := strings.TrimSpace(req.Code); c != "" {
		var existsCount int
		if err := tx.QueryRow(`SELECT COUNT(1) FROM item_codes WHERE code_value = @p1`, c).Scan(&existsCount); err != nil {
			handleDBError(w, err)
			return
		}
		if existsCount == 0 {
			if _, err := tx.Exec(`INSERT INTO item_codes (item_id, code_value, code_type) VALUES (@p1, @p2, 'PRIMARY')`, itemID, c); err != nil {
				handleDBError(w, err)
				return
			}
		}
	}
	for _, code := range req.Codes {
		code = strings.TrimSpace(code)
		if code == "" {
			continue
		}
		if _, err := tx.Exec(`INSERT INTO item_codes (item_id, code_value, code_type) VALUES (@p1, @p2, 'PRIMARY')`, itemID, code); err != nil {
			handleDBError(w, err)
			return
		}
	}

	// أسعار وباركودات التعبئات الموجودة فقط (لا تغيير في الوحدات أو المعاملات)
	pricesChanged := false
	defaultID := 0
	for _, p := range req.Packagings {
		if !p.IsDefaultSale {
			continue
		}
		if defaultID != 0 || p.ID <= 0 {
			sendJSONError(w, "حدد تعبئة افتراضية واحدة مرتبطة بالمادة", 400)
			return
		}
		defaultID = p.ID
	}
	if defaultID != 0 {
		if _, err = tx.Exec("UPDATE item_packagings SET is_default_sale=CASE WHEN id=@p1 THEN 1 ELSE 0 END WHERE item_id=@p2", defaultID, itemID); err != nil {
			handleDBError(w, err)
			return
		}
	}
	for _, p := range req.Packagings {
		if p.ID <= 0 {
			sendJSONError(w, "تعبئة غير مرتبطة بالمادة", 400)
			return
		}
		if p.PurchasePrice < 0 || p.SellPrice < 0 {
			sendJSONError(w, "الأسعار لا يمكن أن تكون سالبة", http.StatusBadRequest)
			return
		}
		res, err := tx.Exec(`UPDATE item_packagings SET purchase_price = @p1, sell_price = @p2 WHERE id = @p3 AND item_id = @p4`,
			p.PurchasePrice, p.SellPrice, p.ID, itemID)
		if err != nil {
			handleDBError(w, err)
			return
		}
		if n, _ := res.RowsAffected(); n == 0 {
			sendJSONError(w, "تعبئة غير موجودة لهذه المادة", http.StatusBadRequest)
			return
		}
		pricesChanged = true

		if _, err = tx.Exec(`DELETE FROM item_codes WHERE packaging_id = @p1 AND item_id = @p2`, p.ID, itemID); err != nil {
			handleDBError(w, err)
			return
		}
		for _, codeVal := range p.Barcodes {
			codeVal = strings.TrimSpace(codeVal)
			if codeVal == "" {
				continue
			}
			if _, err = tx.Exec(`INSERT INTO item_codes (item_id, packaging_id, code_value, code_type) VALUES (@p1, @p2, @p3, 'PACKAGING')`,
				itemID, p.ID, codeVal); err != nil {
				handleDBError(w, err)
				return
			}
		}
	}
	if pricesChanged {
		if err := recalcPackagingCosts(tx, itemID); err != nil {
			handleDBError(w, err)
			return
		}
	}

	// تعديل الرصيد مباشرة: الكمية الجديدة × المعامل المطلق = الرصيد الأساسي الجديد (بالقطعة الصغرى)
	var newBalance interface{}
	if req.SetStock != nil {
		if !decimal4(req.SetStock.Quantity) || req.SetStock.Quantity < 0 {
			sendJSONError(w, "الكمية لا يمكن أن تكون سالبة", http.StatusBadRequest)
			return
		}
		var factor float64
		var whID sql.NullInt64
		err = tx.QueryRow(`
			SELECT p.factor, i.warehouse_id
			FROM item_packagings p JOIN items i ON i.id = p.item_id
			WHERE p.id = @p1 AND p.item_id = @p2 AND i.is_deleted = 0`,
			req.SetStock.PackagingID, itemID).Scan(&factor, &whID)
		if err == sql.ErrNoRows {
			sendJSONError(w, "التعبئة المختارة لتعديل الرصيد غير موجودة", http.StatusBadRequest)
			return
		} else if err != nil {
			handleDBError(w, err)
			return
		}
		if factor <= 0 {
			factor = 1
		}
		warehouseID := 1
		if whID.Valid && whID.Int64 > 0 {
			warehouseID = int(whID.Int64)
		}
		targetBase := round4(req.SetStock.Quantity * factor)
		if !decimal4(targetBase) {
			sendJSONError(w, "الكمية تتجاوز سعة المخزون", 400)
			return
		}

		var currentBase float64
		hasRow := true
		err = tx.QueryRow(`SELECT current_quantity FROM WarehouseStocks WITH (UPDLOCK, ROWLOCK) WHERE warehouse_id = @p1 AND item_id = @p2`,
			warehouseID, itemID).Scan(&currentBase)
		if err == sql.ErrNoRows {
			hasRow = false
		} else if err != nil {
			handleDBError(w, err)
			return
		}

		delta := round4(targetBase - currentBase)
		if delta != 0 {
			if hasRow {
				_, err = tx.Exec(`UPDATE WarehouseStocks SET current_quantity = @p1, updated_at = GETDATE() WHERE warehouse_id = @p2 AND item_id = @p3`,
					targetBase, warehouseID, itemID)
			} else {
				_, err = tx.Exec(`INSERT INTO WarehouseStocks (warehouse_id, item_id, current_quantity, updated_at) VALUES (@p1, @p2, @p3, GETDATE())`,
					warehouseID, itemID, targetBase)
			}
			if err != nil {
				handleDBError(w, err)
				return
			}

			var createdBy interface{}
			if uid, _ := r.Context().Value("user_id").(int); uid > 0 {
				createdBy = uid
			}
			if _, err = tx.Exec(`
				INSERT INTO StockMovements (warehouse_id, item_id, packaging_id, movement_type, quantity_change, balance_after, notes, created_by, created_at)
				VALUES (@p1, @p2, @p3, 'ADJUSTMENT', @p4, @p5, N'تعديل الرصيد من شاشة تعديل المادة', @p6, GETDATE())`,
				warehouseID, itemID, req.SetStock.PackagingID, delta, targetBase, createdBy); err != nil {
				handleDBError(w, err)
				return
			}
		}
		newBalance = targetBase
	}

	if err := tx.Commit(); err != nil {
		handleDBError(w, err)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success":     true,
		"message":     "تم تحديث بيانات المادة بنجاح",
		"new_balance": newBalance,
	})
}

// دالة مساعدة لجلب أكواد المادة
func (h *ItemHandler) getItemCodes(ctx context.Context, itemID int) []models.ItemCode {
	codes := []models.ItemCode{}
	rows, err := h.DB.QueryContext(ctx, `SELECT id, item_id, code_value, code_type FROM item_codes WHERE item_id = @p1`, itemID)
	if err != nil {
		log.Printf("getItemCodes(item %d) query error: %T", itemID, err)
		return codes
	}
	defer rows.Close()

	for rows.Next() {
		var c models.ItemCode
		var codeType sql.NullString
		if err := rows.Scan(&c.ID, &c.ItemID, &c.CodeValue, &codeType); err != nil {
			log.Printf("getItemCodes(item %d) scan error: %T", itemID, err)
			continue
		}
		c.CodeType = codeType.String
		codes = append(codes, c)
	}
	return codes
}

// دالة مساعدة لجلب تعبئات المادة مع اسم الوحدة
func (h *ItemHandler) getItemPackagings(ctx context.Context, itemID int) []models.ItemPackaging {
	packagings := []models.ItemPackaging{}
	rows, err := h.DB.QueryContext(ctx, `
		SELECT
			p.id, p.item_id, p.tier_level, p.unit_id, u.name AS unit_name,
			p.factor, p.qty_per_parent, p.purchase_price, p.cost_price, p.sell_price,
			p.is_default_sale, p.opening_quantity
		FROM item_packagings p
		JOIN Units u ON p.unit_id = u.id
		WHERE p.item_id = @p1
		ORDER BY p.tier_level ASC`, itemID)
	if err != nil {
		log.Printf("getItemPackagings(item %d) query error: %T", itemID, err)
		return packagings
	}
	defer rows.Close()

	for rows.Next() {
		var p models.ItemPackaging
		var opening, factor, qpp, purchase, cost, sell sql.NullFloat64
		var isDefault sql.NullBool

		if err := rows.Scan(
			&p.ID, &p.ItemID, &p.TierLevel, &p.UnitID, &p.UnitName,
			&factor, &qpp, &purchase, &cost, &sell,
			&isDefault, &opening,
		); err != nil {
			log.Printf("getItemPackagings(item %d) scan error: %T", itemID, err)
			continue
		}
		p.Factor = factor.Float64
		p.QtyPerParent = qpp.Float64
		p.PurchasePrice = purchase.Float64
		p.CostPrice = cost.Float64
		p.SellPrice = sell.Float64
		p.IsDefaultSale = isDefault.Bool
		p.OpeningQuantity = opening.Float64

		packagings = append(packagings, p)
	}
	for i := range packagings {
		p := &packagings[i]
		p.Barcodes = h.getPackageBarcodes(ctx, p.ID)
		if len(p.Barcodes) > 0 {
			p.Barcode = p.Barcodes[0]
		}
	}
	return packagings
}

func (h *ItemHandler) getPackageBarcodes(ctx context.Context, packagingID int) []string {
	barcodes := []string{}
	rows, err := h.DB.QueryContext(ctx, `SELECT code_value FROM item_codes WHERE packaging_id = @p1`, packagingID)
	if err != nil {
		return barcodes
	}
	defer rows.Close()

	for rows.Next() {
		var code string
		if err := rows.Scan(&code); err == nil {
			barcodes = append(barcodes, code)
		}
	}
	return barcodes
}

// GetItemByBarcode البحث عن مادة وتعبئتها مباشرة عبر الباركود (المخزن في item_codes)
func (h *ItemHandler) GetItemByBarcode(w http.ResponseWriter, r *http.Request) {
	barcode := strings.TrimSpace(r.URL.Query().Get("barcode"))
	if barcode == "" {
		http.Error(w, "الباركود مطلوب", http.StatusBadRequest)
		return
	}

	query := `
		SELECT TOP 1
			p.id, p.item_id, i.name,
			p.tier_level, p.unit_id, u.name,
			p.factor, p.purchase_price, p.cost_price, p.sell_price, c.code_value, p.is_default_sale
		FROM item_codes c
		JOIN item_packagings p ON p.id = c.packaging_id
		JOIN items i ON p.item_id = i.id
		JOIN Units u ON p.unit_id = u.id
		WHERE c.code_value = @p1 AND i.is_deleted = 0 AND i.is_active = 1
	`

	var pkg models.ItemPackaging
	var itemName string
	var purchase, cost, sell, factor sql.NullFloat64
	var isDefault sql.NullBool

	err := h.DB.QueryRowContext(r.Context(), query+itemScope, barcode, scopeUser(r)).Scan(
		&pkg.ID, &pkg.ItemID, &itemName, &pkg.TierLevel, &pkg.UnitID, &pkg.UnitName,
		&factor, &purchase, &cost, &sell, &pkg.Barcode, &isDefault,
	)
	if err != nil {
		if err == sql.ErrNoRows {
			h.getItemByAlternateCode(w, r, barcode)
			return
		}
		log.Printf("GetItemByBarcode error: %T", err)
		http.Error(w, "حدث خطأ أثناء البحث عن الباركود", http.StatusInternalServerError)
		return
	}
	pkg.Factor = factor.Float64
	pkg.PurchasePrice = purchase.Float64
	pkg.CostPrice = cost.Float64
	pkg.SellPrice = sell.Float64
	pkg.IsDefaultSale = isDefault.Bool
	one := []models.ItemPackaging{pkg}
	restrictCosts(r, one)
	pkg = one[0]

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success":   true,
		"item_name": itemName,
		"packaging": pkg,
	})
}

// getItemByAlternateCode يبحث بكود المادة (items.code) أو أكوادها الإضافية (PRIMARY)
func (h *ItemHandler) getItemByAlternateCode(w http.ResponseWriter, r *http.Request, code string) {
	query := `
		SELECT TOP 1 i.id, i.name
		FROM items i
		WHERE i.is_deleted = 0 AND i.is_active = 1
		  AND (i.code = @p1 OR EXISTS (SELECT 1 FROM item_codes c WHERE c.item_id = i.id AND c.code_value = @p1))
	`
	var itemID int
	var itemName string
	if err := h.DB.QueryRowContext(r.Context(), query+itemScope, code, scopeUser(r)).Scan(&itemID, &itemName); err != nil {
		http.Error(w, "المادة غير موجودة بهذا الباركود", http.StatusNotFound)
		return
	}

	packages := h.getItemPackagings(r.Context(), itemID)
	restrictCosts(r, packages)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success":    true,
		"item_id":    itemID,
		"item_name":  itemName,
		"packagings": packages,
	})
}

// DeleteItem الحذف الناعم للمادة مع تحرير أكوادها وباركوداتها لإمكانية إعادة استخدامها
func (h *ItemHandler) DeleteItem(w http.ResponseWriter, r *http.Request) {
	itemID, err := strconv.Atoi(r.URL.Query().Get("id"))
	if err != nil || itemID <= 0 {
		sendJSONError(w, "معرف المادة غير صالح", http.StatusBadRequest)
		return
	}

	tx, err := h.DB.BeginTx(r.Context(), nil)
	if err != nil {
		sendJSONError(w, "فشل بدء المعاملة", http.StatusInternalServerError)
		return
	}
	defer tx.Rollback()
	if !lockItem(w, r, tx, itemID) {
		return
	}
	if _, err = tx.Exec(`UPDATE items SET is_deleted = 1 WHERE id = @p1`, itemID); err != nil {
		handleDBError(w, err)
		return
	}
	// التعبئات والحركات التاريخية تبقى لسلامة الفواتير القديمة، وتُحرَّر الأكواد فقط
	if _, err = tx.Exec(`DELETE FROM item_codes WHERE item_id = @p1`, itemID); err != nil {
		handleDBError(w, err)
		return
	}
	if err = tx.Commit(); err != nil {
		handleDBError(w, err)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"message": "تم حذف المادة بنجاح",
	})
}

func sendJSONError(w http.ResponseWriter, message string, statusCode int) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(statusCode)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": false,
		"error":   message,
	})
}

func handleDBError(w http.ResponseWriter, err error) {
	errStr := err.Error()
	if strings.Contains(errStr, "2601") || strings.Contains(errStr, "2627") || strings.Contains(errStr, "duplicate key") {
		log.Printf("duplicate key error: %T", err)
		sendJSONError(w, "قيمة مكررة (كود أو باركود مستخدم مسبقاً)", http.StatusBadRequest)
		return
	}
	log.Printf("db error: %T", err)
	sendJSONError(w, "حدث خطأ في قاعدة البيانات", http.StatusInternalServerError)
}

const itemScope = ` AND (@scopeUser=0 OR EXISTS (SELECT 1 FROM UserWarehouses uw JOIN Warehouses aw ON aw.id=uw.warehouse_id WHERE aw.is_active=1 AND aw.is_deleted=0 AND uw.user_id=@scopeUser AND uw.warehouse_id=i.warehouse_id))`

func lockItem(w http.ResponseWriter, r *http.Request, tx *sql.Tx, id int) bool {
	var wh sql.NullInt64
	err := tx.QueryRow("SELECT warehouse_id FROM items WITH(UPDLOCK,HOLDLOCK) WHERE id=@p1 AND is_deleted=0", id).Scan(&wh)
	if err == sql.ErrNoRows {
		sendJSONError(w, "المادة غير موجودة", 404)
		return false
	}
	if err != nil {
		w.WriteHeader(500)
		return false
	}
	if !hasWarehouseAccess(r, int(wh.Int64)) {
		forbidWarehouse(w)
		return false
	}
	return true
}
func validPackagingInput(req models.CreateItemRequest) bool {
	if len(req.Codes) > 500 || len(req.Packagings) > 3 || !fits(req.Code, 100) || req.Notes != nil && !fits(*req.Notes, 500) {
		return false
	}
	for _, code := range req.Codes {
		if !fits(code, 100) {
			return false
		}
	}
	total := 0
	for _, p := range req.Packagings {
		for _, code := range p.Barcodes {
			if !fits(code, 100) {
				return false
			}
		}
		if p.OpeningQuantity < 0 || p.OpeningQuantity >= 1e14 || !decimal4(p.Factor) {
			return false
		}
		total += len(p.Barcodes)
		if p.PurchasePrice < 0 || p.PurchasePrice >= 1e14 || p.SellPrice >= 1e14 || p.SellPrice < 0 || p.Factor < 0 || p.Factor > 1e10 || total > 1000 {
			return false
		}
	}
	return true
}

func validateItemReferences(w http.ResponseWriter, tx *sql.Tx, req models.CreateItemRequest, warehouse int) bool {
	var valid int
	err := tx.QueryRow(`SELECT CASE WHEN
 (@p1=0 OR EXISTS(SELECT 1 FROM Warehouses WITH(HOLDLOCK) WHERE id=@p1 AND is_active=1 AND is_deleted=0))
 AND (@p2 IS NULL OR EXISTS(SELECT 1 FROM Categories WITH(HOLDLOCK) WHERE id=@p2 AND is_active=1 AND is_deleted=0))
 AND (@p3 IS NULL OR EXISTS(SELECT 1 FROM Suppliers WITH(HOLDLOCK) WHERE id=@p3 AND is_active=1 AND is_deleted=0))
 THEN 1 ELSE 0 END`, warehouse, req.CategoryID, req.SupplierID).Scan(&valid)
	if err != nil {
		w.WriteHeader(500)
		return false
	}
	if valid != 1 {
		sendJSONError(w, "اختر مخزناً وصنفاً ومورداً صالحين من القوائم المتاحة", 400)
		return false
	}
	if warehouse == 0 {
		return true
	}
	defaults := 0
	for i, p := range req.Packagings {
		if p.IsDefaultSale {
			defaults++
		}
		if p.TierLevel != i+1 || p.UnitID <= 0 || !decimal4(p.Factor) || p.OpeningQuantity*p.Factor >= 1e14 {
			sendJSONError(w, "راجع ترتيب التعبئات والوحدات والكميات", 400)
			return false
		}
		if err := tx.QueryRow("SELECT COUNT(*) FROM Units WITH(HOLDLOCK) WHERE id=@p1 AND is_deleted=0", p.UnitID).Scan(&valid); err != nil {
			w.WriteHeader(500)
			return false
		}
		if valid != 1 {
			sendJSONError(w, "وحدة التعبئة غير متاحة", 400)
			return false
		}
	}
	if defaults > 1 {
		sendJSONError(w, "حدد تعبئة بيع افتراضية واحدة", 400)
		return false
	}
	if defaults == 0 {
		req.Packagings[0].IsDefaultSale = true
	}
	return true
}
