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
		i.is_active, ISNULL(i.is_favorite, 0) AS is_favorite, i.is_deleted, i.created_at, i.code,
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
		&codeVal,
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
	item.Codes = h.getItemCodes(item.ID)
	item.Packagings = h.getItemPackagings(item.ID)
	fillPackagingStock(item.Packagings, item.Quantity)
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
	roleID, _ := r.Context().Value("role_id").(int)
	warehouseIDs, _ := r.Context().Value("warehouse_ids").([]int)

	query := itemSelectBase
	var rows *sql.Rows
	var err error

	if roleID == 1 {
		rows, err = h.DB.Query(query + ` ORDER BY i.id DESC`)
	} else {
		if len(warehouseIDs) == 0 {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]interface{}{
				"success": true,
				"items":   []models.Item{},
			})
			return
		}

		placeholders := make([]string, len(warehouseIDs))
		args := make([]interface{}, len(warehouseIDs))
		for i, id := range warehouseIDs {
			placeholders[i] = "@p" + strconv.Itoa(i+1)
			args[i] = id
		}

		query += ` AND i.warehouse_id IN (` + strings.Join(placeholders, ",") + `) ORDER BY i.id DESC`
		rows, err = h.DB.Query(query, args...)
	}

	if err != nil {
		http.Error(w, "فشل في جلب المواد: "+err.Error(), http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	items := []models.Item{}
	for rows.Next() {
		item, err := h.scanItem(rows)
		if err != nil {
			http.Error(w, "خطأ أثناء قراءة بيانات المواد: "+err.Error(), http.StatusInternalServerError)
			return
		}
		items = append(items, item)
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"items":   items,
	})
}

// GetItem جلب مادة واحدة بتفاصيلها الكاملة
func (h *ItemHandler) GetItem(w http.ResponseWriter, r *http.Request) {
	itemID, err := strconv.Atoi(r.URL.Query().Get("id"))
	if err != nil || itemID <= 0 {
		http.Error(w, "معرف المادة غير صالح", http.StatusBadRequest)
		return
	}

	item, err := h.scanItem(h.DB.QueryRow(itemSelectBase+` AND i.id = @p1`, itemID))
	if err != nil {
		if err == sql.ErrNoRows {
			http.Error(w, "المادة غير موجودة", http.StatusNotFound)
			return
		}
		http.Error(w, "فشل جلب المادة: "+err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"item":    item,
	})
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

	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		sendJSONError(w, "اسم المادة مطلوب", http.StatusBadRequest)
		return
	}
	if len(req.Packagings) == 0 {
		sendJSONError(w, "يجب تعريف تعبئة واحدة على الأقل", http.StatusBadRequest)
		return
	}

	// تحويل المعاملات النسبية القادمة من الواجهة إلى مطلقة (مرة واحدة)
	req.Packagings = normalizePackagings(req.Packagings)

	// كود المادة: الفارغ يُحفظ NULL حتى لا يتعارض مع قيد الفرادة
	var codeParam interface{}
	if c := strings.TrimSpace(req.Code); c != "" {
		codeParam = c
	}

	// المخزن إلزامي: الافتراضي 1، ويُحفظ في items ويطابق WarehouseStocks
	warehouseID := 1
	if req.WarehouseID != nil && *req.WarehouseID > 0 {
		warehouseID = *req.WarehouseID
	}

	userID, _ := r.Context().Value("user_id").(int)

	tx, err := h.DB.Begin()
	if err != nil {
		sendJSONError(w, "فشل بدء معاملة قاعدة البيانات", http.StatusInternalServerError)
		return
	}
	defer tx.Rollback()

	var itemID int
	err = tx.QueryRow(`
		INSERT INTO items (name, category_id, supplier_id, warehouse_id, code, is_active, is_favorite, is_deleted, created_at)
		OUTPUT INSERTED.id
		VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, 0, GETDATE())`,
		req.Name, req.CategoryID, req.SupplierID, warehouseID, codeParam, req.IsActive, req.IsFavorite).Scan(&itemID)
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
	totalBaseQty := calculateTotalBaseQuantity(req.Packagings)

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
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		sendJSONError(w, "اسم المادة مطلوب", http.StatusBadRequest)
		return
	}

	var codeParam interface{}
	if c := strings.TrimSpace(req.Code); c != "" {
		codeParam = c
	}

	tx, err := h.DB.Begin()
	if err != nil {
		sendJSONError(w, "فشل بدء معاملة قاعدة البيانات", http.StatusInternalServerError)
		return
	}
	defer tx.Rollback()

	res, err := tx.Exec(`
		UPDATE items
		SET name = @p1, category_id = @p2, supplier_id = @p3, code = @p4, is_active = @p5, is_favorite = @p6
		WHERE id = @p7 AND is_deleted = 0`,
		req.Name, req.CategoryID, req.SupplierID, codeParam, req.IsActive, req.IsFavorite, itemID)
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
	for _, p := range req.Packagings {
		if p.ID <= 0 {
			continue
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
		if req.SetStock.Quantity < 0 {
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
		targetBase := req.SetStock.Quantity * factor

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

		delta := targetBase - currentBase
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
func (h *ItemHandler) getItemCodes(itemID int) []models.ItemCode {
	codes := []models.ItemCode{}
	rows, err := h.DB.Query(`SELECT id, item_id, code_value, code_type FROM item_codes WHERE item_id = @p1`, itemID)
	if err != nil {
		log.Printf("getItemCodes(item %d) query error: %v", itemID, err)
		return codes
	}
	defer rows.Close()

	for rows.Next() {
		var c models.ItemCode
		var codeType sql.NullString
		if err := rows.Scan(&c.ID, &c.ItemID, &c.CodeValue, &codeType); err != nil {
			log.Printf("getItemCodes(item %d) scan error: %v", itemID, err)
			continue
		}
		c.CodeType = codeType.String
		codes = append(codes, c)
	}
	return codes
}

// دالة مساعدة لجلب تعبئات المادة مع اسم الوحدة
func (h *ItemHandler) getItemPackagings(itemID int) []models.ItemPackaging {
	packagings := []models.ItemPackaging{}
	rows, err := h.DB.Query(`
		SELECT
			p.id, p.item_id, p.tier_level, p.unit_id, u.name AS unit_name,
			p.factor, p.qty_per_parent, p.purchase_price, p.cost_price, p.sell_price,
			p.is_default_sale, p.opening_quantity
		FROM item_packagings p
		JOIN Units u ON p.unit_id = u.id
		WHERE p.item_id = @p1
		ORDER BY p.tier_level ASC`, itemID)
	if err != nil {
		log.Printf("getItemPackagings(item %d) query error: %v", itemID, err)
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
			log.Printf("getItemPackagings(item %d) scan error: %v", itemID, err)
			continue
		}
		p.Factor = factor.Float64
		p.QtyPerParent = qpp.Float64
		p.PurchasePrice = purchase.Float64
		p.CostPrice = cost.Float64
		p.SellPrice = sell.Float64
		p.IsDefaultSale = isDefault.Bool
		p.OpeningQuantity = opening.Float64

		p.Barcodes = h.getPackageBarcodes(p.ID)
		if len(p.Barcodes) > 0 {
			p.Barcode = p.Barcodes[0]
		}

		packagings = append(packagings, p)
	}
	return packagings
}

func (h *ItemHandler) getPackageBarcodes(packagingID int) []string {
	barcodes := []string{}
	rows, err := h.DB.Query(`SELECT code_value FROM item_codes WHERE packaging_id = @p1`, packagingID)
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

	err := h.DB.QueryRow(query, barcode).Scan(
		&pkg.ID, &pkg.ItemID, &itemName, &pkg.TierLevel, &pkg.UnitID, &pkg.UnitName,
		&factor, &purchase, &cost, &sell, &pkg.Barcode, &isDefault,
	)
	if err != nil {
		if err == sql.ErrNoRows {
			h.getItemByAlternateCode(w, barcode)
			return
		}
		log.Printf("GetItemByBarcode error: %v", err)
		http.Error(w, "حدث خطأ أثناء البحث عن الباركود", http.StatusInternalServerError)
		return
	}
	pkg.Factor = factor.Float64
	pkg.PurchasePrice = purchase.Float64
	pkg.CostPrice = cost.Float64
	pkg.SellPrice = sell.Float64
	pkg.IsDefaultSale = isDefault.Bool

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success":   true,
		"item_name": itemName,
		"packaging": pkg,
	})
}

// getItemByAlternateCode يبحث بكود المادة (items.code) أو أكوادها الإضافية (PRIMARY)
func (h *ItemHandler) getItemByAlternateCode(w http.ResponseWriter, code string) {
	query := `
		SELECT TOP 1 i.id, i.name
		FROM items i
		WHERE i.is_deleted = 0 AND i.is_active = 1
		  AND (i.code = @p1 OR EXISTS (SELECT 1 FROM item_codes c WHERE c.item_id = i.id AND c.code_value = @p1))
	`
	var itemID int
	var itemName string
	if err := h.DB.QueryRow(query, code).Scan(&itemID, &itemName); err != nil {
		http.Error(w, "المادة غير موجودة بهذا الباركود", http.StatusNotFound)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success":    true,
		"item_id":    itemID,
		"item_name":  itemName,
		"packagings": h.getItemPackagings(itemID),
	})
}

// DeleteItem الحذف الناعم للمادة مع تحرير أكوادها وباركوداتها لإمكانية إعادة استخدامها
func (h *ItemHandler) DeleteItem(w http.ResponseWriter, r *http.Request) {
	itemID, err := strconv.Atoi(r.URL.Query().Get("id"))
	if err != nil || itemID <= 0 {
		sendJSONError(w, "معرف المادة غير صالح", http.StatusBadRequest)
		return
	}

	tx, err := h.DB.Begin()
	if err != nil {
		sendJSONError(w, "فشل بدء المعاملة", http.StatusInternalServerError)
		return
	}
	defer tx.Rollback()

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
		log.Printf("duplicate key error: %v", err)
		sendJSONError(w, "قيمة مكررة (كود أو باركود مستخدم مسبقاً): "+errStr, http.StatusBadRequest)
		return
	}
	log.Printf("db error: %v", err)
	sendJSONError(w, "حدث خطأ في قاعدة البيانات: "+errStr, http.StatusInternalServerError)
}