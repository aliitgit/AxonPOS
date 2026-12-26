package handlers

import (
	"casher/models"
	"database/sql"
	"encoding/json"
	"log"
	"math"
	"net/http"
	"strconv"
	"strings"
)

var allowedHighlightColors = map[string]string{
	"emerald": "emerald",
	"amber":   "amber",
	"sky":     "sky",
	"indigo":  "indigo",
}

func normalizeColor(c string) string {
	key := strings.TrimSpace(strings.ToLower(c))
	if val, ok := allowedHighlightColors[key]; ok {
		return val
	}
	return "emerald"
}

// hasWarehouseAccess: الأدمن (role_id=1) يصل لكل المخازن، غيره فقط لمخازنه المسموحة
func hasWarehouseAccess(r *http.Request, warehouseID int) bool {
	if roleID, _ := r.Context().Value("role_id").(int); roleID == 1 {
		return true
	}
	ids, _ := r.Context().Value("warehouse_ids").([]int)
	for _, id := range ids {
		if id == warehouseID {
			return true
		}
	}
	return false
}

func forbidWarehouse(w http.ResponseWriter) {
	w.WriteHeader(http.StatusForbidden)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"success": false,
		"message": "ليست لديك صلاحية على هذا المخزن",
	})
}

// GetWarehouseStockCountHandler يعرض مواد المخزن المحدد مع حالة الجرد والفلاتر الدقيقة
func GetWarehouseStockCountHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		warehouseIDStr := strings.TrimSpace(r.URL.Query().Get("warehouse_id"))
		warehouseID, err := strconv.Atoi(warehouseIDStr)
		if err != nil || warehouseID <= 0 {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "يجب تحديد مخزن صحيح (warehouse_id)",
			})
			return
		}

		if !hasWarehouseAccess(r, warehouseID) {
			forbidWarehouse(w)
			return
		}

		search := strings.TrimSpace(r.URL.Query().Get("search"))
		categoryFilter := strings.TrimSpace(r.URL.Query().Get("category_id"))
		supplierFilter := strings.TrimSpace(r.URL.Query().Get("supplier_id"))
		statusFilter := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("status")))      // all | active | inactive
		countStatus := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("count_status"))) // all | counted | uncounted
		qtyFilter := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("qty_filter")))     // all | zero | negative | below | above

		var minQty, maxQty *float64
		if v := strings.TrimSpace(r.URL.Query().Get("min_qty")); v != "" {
			if p, err := strconv.ParseFloat(v, 64); err == nil {
				minQty = &p
			}
		}
		if v := strings.TrimSpace(r.URL.Query().Get("max_qty")); v != "" {
			if p, err := strconv.ParseFloat(v, 64); err == nil {
				maxQty = &p
			}
		}

		var categoryID *int
		if categoryFilter != "" && categoryFilter != "all" {
			if cid, err := strconv.Atoi(categoryFilter); err == nil && cid > 0 {
				categoryID = &cid
			}
		}

		var supplierID *int
		if supplierFilter != "" && supplierFilter != "all" {
			if sid, err := strconv.Atoi(supplierFilter); err == nil && sid > 0 {
				supplierID = &sid
			}
		}

		query := `
			;WITH Tier1Pkg AS (
				SELECT
					ip.item_id,
					COALESCE(u.name, N'وحدة') AS tier1_unit_name,
					CAST(CASE WHEN COALESCE(ip.factor, 0) > 0 THEN ip.factor ELSE 1 END AS FLOAT) AS tier1_factor,
					CAST(COALESCE(ip.purchase_price, 0) AS FLOAT) AS purchase_price,
					CAST(COALESCE(ip.sell_price, 0) AS FLOAT) AS sell_price,
					COALESCE(ip.barcode, N'') AS barcode,
					ROW_NUMBER() OVER (
						PARTITION BY ip.item_id
						ORDER BY CASE WHEN ip.tier_level = 1 THEN 0 ELSE 1 END, ip.tier_level ASC, ip.id ASC
					) AS rn
				FROM dbo.item_packagings ip
				LEFT JOIN dbo.units u ON u.id = ip.unit_id
			),
			SmallPkg AS (
				SELECT
					ip.item_id,
					COALESCE(u.name, N'قطعة') AS small_unit_name,
					ROW_NUMBER() OVER (PARTITION BY ip.item_id ORDER BY ip.tier_level DESC, ip.id DESC) AS rn
				FROM dbo.item_packagings ip
				LEFT JOIN dbo.units u ON u.id = ip.unit_id
			),
			ItemCodesAgg AS (
				SELECT
					ic.item_id,
					STRING_AGG(ic.code_value, N',') AS codes_csv
				FROM dbo.item_codes ic
				GROUP BY ic.item_id
			)
			SELECT
				i.id AS item_id,
				i.name AS item_name,
				COALESCE(i.code, N'') AS item_code,
				COALESCE(t1.barcode, N'') AS barcode,
				i.category_id,
				COALESCE(c.name, N'بدون صنف') AS category_name,
				i.supplier_id,
				COALESCE(s.name, N'بدون مورد') AS supplier_name,
				CAST(COALESCE(i.is_active, 1) AS BIT) AS is_active,
				COALESCE(t1.tier1_unit_name, N'وحدة') AS tier1_unit_name,
				COALESCE(t1.tier1_factor, 1) AS tier1_factor,
				COALESCE(sp.small_unit_name, t1.tier1_unit_name, N'وحدة') AS small_unit_name,
				CAST(COALESCE(ws.current_quantity, 0) AS FLOAT) AS system_quantity,
				wsc.counted_quantity,
				wsc.system_quantity AS counted_system_quantity,
				wsc.variance_quantity,
				wsc.notes,
				CAST(COALESCE(wsc.is_counted, 0) AS BIT) AS is_counted,
				COALESCE(NULLIF(LTRIM(RTRIM(wsc.highlight_color)), ''), N'emerald') AS highlight_color,
				COALESCE(NULLIF(LTRIM(RTRIM(usr.full_name)), ''), usr.username) AS counted_by_name,
				wsc.counted_at,
				wsc.updated_at
			FROM dbo.Items i
			INNER JOIN dbo.Warehouses w ON w.id = @p1 AND COALESCE(w.is_deleted, 0) = 0
			LEFT JOIN dbo.WarehouseStocks ws ON ws.item_id = i.id AND ws.warehouse_id = @p1
			LEFT JOIN dbo.WarehouseStockCounts wsc ON wsc.item_id = i.id AND wsc.warehouse_id = @p1
			LEFT JOIN dbo.Categories c ON c.id = i.category_id
			LEFT JOIN dbo.Suppliers s ON s.id = i.supplier_id
			LEFT JOIN Tier1Pkg t1 ON t1.item_id = i.id AND t1.rn = 1
			LEFT JOIN SmallPkg sp ON sp.item_id = i.id AND sp.rn = 1
			LEFT JOIN ItemCodesAgg ica ON ica.item_id = i.id
			LEFT JOIN dbo.users usr ON usr.id = wsc.counted_by
			WHERE COALESCE(i.is_deleted, 0) = 0
			  AND (
				i.warehouse_id = @p1
				OR ws.item_id IS NOT NULL
				OR wsc.item_id IS NOT NULL
			  )
			  AND (@p2 IS NULL OR i.category_id = @p2)
			  AND (@p3 IS NULL OR i.supplier_id = @p3)
			  AND (
				@p4 = '' OR @p4 = 'all'
				OR (@p4 = 'active' AND COALESCE(i.is_active, 1) = 1)
				OR (@p4 = 'inactive' AND COALESCE(i.is_active, 1) = 0)
			  )
			  AND (
				@p5 = ''
				OR LOWER(i.name) LIKE LOWER(CONCAT(N'%', @p5, N'%'))
				OR LOWER(COALESCE(i.code, N'')) LIKE LOWER(CONCAT(N'%', @p5, N'%'))
				OR LOWER(COALESCE(t1.barcode, N'')) LIKE LOWER(CONCAT(N'%', @p5, N'%'))
				OR LOWER(COALESCE(ica.codes_csv, N'')) LIKE LOWER(CONCAT(N'%', @p5, N'%'))
			  )
			ORDER BY COALESCE(wsc.is_counted, 0) ASC, i.name ASC, i.id ASC
		`

		rows, err := db.QueryContext(r.Context(), query, warehouseID, categoryID, supplierID, statusFilter, search)
		if err != nil {
			log.Printf("GetWarehouseStockCountHandler query error: %T", err)
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "تعذر جلب مواد الجرد من قاعدة البيانات",
			})
			return
		}
		defer rows.Close()

		items := make([]models.StockCountItemRow, 0)
		var countedTotal, uncountedTotal int

		for rows.Next() {
			var row models.StockCountItemRow
			var catID, supID sql.NullInt64
			var countedQty, countedSystemQty, varianceQty sql.NullFloat64
			var countedByName, countNotes sql.NullString
			var countedAt, updatedAt sql.NullTime

			if err := rows.Scan(
				&row.ItemID, &row.ItemName, &row.ItemCode, &row.Barcode,
				&catID, &row.CategoryName, &supID, &row.SupplierName,
				&row.IsActive,
				&row.Tier1UnitName, &row.Tier1Factor, &row.SmallUnitName,
				&row.SystemQuantity,
				&countedQty, &countedSystemQty, &varianceQty, &countNotes,
				&row.IsCounted, &row.HighlightColor,
				&countedByName, &countedAt, &updatedAt,
			); err != nil {
				log.Printf("GetWarehouseStockCountHandler scan error: %T", err)
				continue
			}

			if catID.Valid {
				v := int(catID.Int64)
				row.CategoryID = &v
			}
			if supID.Valid {
				v := int(supID.Int64)
				row.SupplierID = &v
			}
			if countedQty.Valid {
				v := countedQty.Float64
				row.CountedQuantity = &v
			}
			if countedSystemQty.Valid {
				v := countedSystemQty.Float64
				row.CountedSystemQuantity = &v
			}
			if varianceQty.Valid {
				v := varianceQty.Float64
				row.VarianceQuantity = &v
			}
			if countNotes.Valid {
				v := countNotes.String
				row.Notes = &v
			}
			if countedByName.Valid {
				v := countedByName.String
				row.CountedByName = &v
			}
			if countedAt.Valid {
				t := countedAt.Time
				row.CountedAt = &t
			}
			if updatedAt.Valid {
				t := updatedAt.Time
				row.UpdatedAt = &t
			}

			// الكمية بالتعبئة الكبرى: عدد كامل + باقي بالوحدة الصغرى
			f := row.Tier1Factor
			if f <= 0 {
				f = 1
			}
			row.Tier1Quantity = row.SystemQuantity / f
			if f > 1 {
				row.Tier1Whole = math.Trunc(row.SystemQuantity/f + math.Copysign(1e-9, row.SystemQuantity))
				row.RemainderSmall = math.Round((row.SystemQuantity-row.Tier1Whole*f)*10000) / 10000
			} else {
				row.Tier1Whole = row.SystemQuantity
			}

			// فلاتر الكميات الدقيقة بناءً على كمية التعبئة الأولى الكبرى
			if minQty != nil && row.Tier1Quantity < *minQty {
				continue
			}
			if maxQty != nil && row.Tier1Quantity > *maxQty {
				continue
			}

			switch qtyFilter {
			case "zero":
				if row.Tier1Quantity != 0 {
					continue
				}
			case "negative":
				if row.Tier1Quantity >= 0 {
					continue
				}
			case "below":
				if minQty == nil || row.Tier1Quantity >= *minQty {
					continue
				}
			case "above":
				if maxQty == nil || row.Tier1Quantity <= *maxQty {
					continue
				}
			}

			// فلتر حالة الجرد
			switch countStatus {
			case "counted":
				if !row.IsCounted {
					continue
				}
			case "uncounted":
				if row.IsCounted {
					continue
				}
			}

			items = append(items, row)
			if row.IsCounted {
				countedTotal++
			} else {
				uncountedTotal++
			}
		}

		if err := rows.Err(); err != nil {
			log.Printf("GetWarehouseStockCountHandler rows error: %T", err)
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "انقطعت قراءة مواد الجرد",
			})
			return
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"items":   items,
			"summary": map[string]interface{}{
				"total_items":     len(items),
				"counted_count":   countedTotal,
				"uncounted_count": uncountedTotal,
			},
		})
	}
}

// ToggleWarehouseStockCountHandler يعلّم المادة أو يلغي تعليمها بلون في dbo.WarehouseStockCounts
func ToggleWarehouseStockCountHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		var req models.ToggleStockCountRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "صيغة البيانات المرسلة غير صالحة",
			})
			return
		}

		if !optionalText(w, req.Notes, 500, "الملاحظات") {
			return
		}
		if req.WarehouseID <= 0 || req.ItemID <= 0 {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "معرّف المخزن ومعرّف المادة مطلوبان",
			})
			return
		}

		if !hasWarehouseAccess(r, req.WarehouseID) {
			forbidWarehouse(w)
			return
		}

		// جلب الرصيد النظامي الحالي للمادة في هذا المخزن
		tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
		if err != nil {
			w.WriteHeader(500)
			return
		}
		defer tx.Rollback()
		var sysQty float64
		err = tx.QueryRowContext(r.Context(), `SELECT CAST(COALESCE(ws.current_quantity,0) AS FLOAT)
 FROM items i LEFT JOIN WarehouseStocks ws WITH(UPDLOCK,HOLDLOCK) ON ws.item_id=i.id AND ws.warehouse_id=@p1
 WHERE i.id=@p2 AND i.is_deleted=0 AND (ws.item_id IS NOT NULL OR i.warehouse_id=@p1)`, req.WarehouseID, req.ItemID).Scan(&sysQty)
		if err == sql.ErrNoRows {
			forbidWarehouse(w)
			return
		}
		if err != nil {
			log.Printf("ToggleWarehouseStockCountHandler get stock error: %T", err)
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "تعذر قراءة رصيد المادة في المخزن",
			})
			return
		}

		// قراءة الحالة السابقة إن وجدت، بما فيها لقطة الرصيد والكمية الفعلية والملاحظات.
		var currentCounted bool
		var prevColor string
		var prevCountedQty, prevSnapshotQty sql.NullFloat64
		var prevNotes sql.NullString
		err = tx.QueryRowContext(r.Context(), `
			SELECT
				COALESCE(is_counted, 0),
				COALESCE(NULLIF(LTRIM(RTRIM(highlight_color)), ''), N'emerald'),
				counted_quantity,
				system_quantity,
				notes
			FROM dbo.WarehouseStockCounts
			WHERE warehouse_id = @p1 AND item_id = @p2
		`, req.WarehouseID, req.ItemID).Scan(
			&currentCounted, &prevColor, &prevCountedQty, &prevSnapshotQty, &prevNotes,
		)
		if err != nil && err != sql.ErrNoRows {
			log.Printf("ToggleWarehouseStockCountHandler get prev count error: %T", err)
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "تعذر قراءة حالة الجرد السابقة",
			})
			return
		}

		if req.CountedQuantity != nil && (!decimal4(*req.CountedQuantity) || *req.CountedQuantity < 0) {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "الكمية الفعلية يجب أن تكون رقماً صحيحاً أو عشرياً غير سالب",
			})
			return
		}

		nextCounted := !currentCounted
		if req.IsCounted != nil {
			nextCounted = *req.IsCounted
		}

		color := prevColor
		if strings.TrimSpace(req.HighlightColor) != "" {
			color = normalizeColor(req.HighlightColor)
		} else if color == "" {
			color = "emerald"
		}

		// عند تعديل نتيجة جرد موجودة نحافظ على رصيد النظام الذي سُجل في وقت الجرد،
		// أما أول جرد جديد فيأخذ لقطة من الرصيد الحالي للمخزن.
		snapshotSystemQty := sysQty
		if currentCounted && prevSnapshotQty.Valid {
			snapshotSystemQty = prevSnapshotQty.Float64
		}

		var countedQty *float64
		var varianceQty *float64
		if nextCounted {
			var actualQty float64
			switch {
			case req.CountedQuantity != nil:
				actualQty = *req.CountedQuantity
			case currentCounted && prevCountedQty.Valid:
				actualQty = prevCountedQty.Float64
			default:
				// التوافق مع الطلبات القديمة: التعليم السريع يعتمد رصيد النظام ككمية فعلية.
				actualQty = snapshotSystemQty
			}
			countedQty = &actualQty
			variance := actualQty - snapshotSystemQty
			varianceQty = &variance
		}

		var notes *string
		if req.Notes != nil {
			value := strings.TrimSpace(*req.Notes)
			notes = &value
		} else if prevNotes.Valid {
			value := prevNotes.String
			notes = &value
		}

		// لا نغيّر وقت الجرد أو اسم القائم به عند تغيير لون العلامة فقط.
		updateCountMetadata := nextCounted && (!currentCounted || req.CountedQuantity != nil || req.Notes != nil)

		// استخراج معرف المستخدم من السياق إن وُجد (اختياري)
		var userID *int
		if uidVal, ok := r.Context().Value("user_id").(int); ok && uidVal > 0 {
			userID = &uidVal
		}

		upsertQuery := `
			MERGE dbo.WarehouseStockCounts WITH (HOLDLOCK) AS target
			USING (SELECT @p1 AS warehouse_id, @p2 AS item_id) AS src
			ON (target.warehouse_id = src.warehouse_id AND target.item_id = src.item_id)
			WHEN MATCHED THEN
				UPDATE SET
					is_counted = @p3,
					counted_quantity = @p4,
					system_quantity = @p5,
					variance_quantity = @p6,
					highlight_color = @p7,
					notes = @p9,
					counted_by = CASE WHEN @p10 = 1 THEN COALESCE(@p8, target.counted_by) ELSE target.counted_by END,
					counted_at = CASE WHEN @p10 = 1 THEN SYSDATETIME() ELSE target.counted_at END,
					updated_at = SYSDATETIME()
			WHEN NOT MATCHED THEN
				INSERT (
					warehouse_id, item_id, is_counted, counted_quantity,
					system_quantity, variance_quantity, highlight_color, counted_by,
					notes, counted_at, updated_at
				)
				VALUES (
					@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8,
					@p9, CASE WHEN @p3 = 1 THEN SYSDATETIME() ELSE NULL END, SYSDATETIME()
				);
		`

		_, err = tx.ExecContext(
			r.Context(),
			upsertQuery,
			req.WarehouseID,
			req.ItemID,
			nextCounted,
			countedQty,
			snapshotSystemQty,
			varianceQty,
			color,
			userID,
			notes,
			updateCountMetadata,
		)
		if err == nil {
			err = tx.Commit()
		}

		if err != nil {
			log.Printf("ToggleWarehouseStockCountHandler upsert error: %T", err)
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "تعذر حفظ حالة تعليم الجرد",
			})
			return
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":                 true,
			"warehouse_id":            req.WarehouseID,
			"item_id":                 req.ItemID,
			"is_counted":              nextCounted,
			"system_quantity":         snapshotSystemQty,
			"current_system_quantity": sysQty,
			"counted_quantity":        countedQty,
			"variance_quantity":       varianceQty,
			"notes":                   notes,
			"highlight_color":         color,
		})
	}
}

// ResetWarehouseStockCountsHandler يلغي تعليم الجرد لمواد محددة أو لمخزن كامل
func ResetWarehouseStockCountsHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		var req models.ResetStockCountsRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.WarehouseID <= 0 {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "يجب تحديد مخزن صحيح",
			})
			return
		}

		if !hasWarehouseAccess(r, req.WarehouseID) {
			forbidWarehouse(w)
			return
		}

		var err error
		if len(req.ItemIDs) > 1500 {
			saleJSONError(w, 400, "عدد المواد كبير جداً")
			return
		}
		if len(req.ItemIDs) == 0 {
			_, err = db.ExecContext(r.Context(), `
				UPDATE dbo.WarehouseStockCounts
				SET is_counted = 0, counted_quantity = NULL, variance_quantity = NULL, updated_at = SYSDATETIME()
				WHERE warehouse_id = @p1
			`, req.WarehouseID)
		} else {
			placeholders := make([]string, len(req.ItemIDs))
			args := make([]interface{}, 0, len(req.ItemIDs)+1)
			args = append(args, req.WarehouseID)
			for i, id := range req.ItemIDs {
				placeholders[i] = "@p" + strconv.Itoa(i+2)
				args = append(args, id)
			}
			q := `
				UPDATE dbo.WarehouseStockCounts
				SET is_counted = 0, counted_quantity = NULL, variance_quantity = NULL, updated_at = SYSDATETIME()
				WHERE warehouse_id = @p1 AND item_id IN (` + strings.Join(placeholders, ",") + `)
			`
			_, err = db.ExecContext(r.Context(), q, args...)
		}

		if err != nil {
			log.Printf("ResetWarehouseStockCountsHandler error: %T", err)
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"message": "تعذر إلغاء تعليم الجرد",
			})
			return
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم إلغاء تعليم الجرد بنجاح",
		})
	}
}
