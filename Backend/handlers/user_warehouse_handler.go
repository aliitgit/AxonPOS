package handlers

import (
	"casher/models"
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
)

// GetUserWarehousesHandler جلب كافة المخازن وتحديد المسموح منها للمستخدم
func GetUserWarehousesHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userIDStr := r.URL.Query().Get("user_id")
		if userIDStr == "" {
			http.Error(w, "معرف المستخدم مطلوب", http.StatusBadRequest)
			return
		}

		userID, err := strconv.Atoi(userIDStr)
		if err != nil {
			http.Error(w, "معرف المستخدم غير صالح", http.StatusBadRequest)
			return
		}

		// استعلام يجلب جميع المخازن غير المحذوفة مع معلمة (has_access)
		query := `
			SELECT 
				w.id, 
				w.name, 
				w.code, 
				w.is_main,
				CASE WHEN uw.user_id IS NOT NULL THEN 1 ELSE 0 END AS has_access
			FROM Warehouses w
			LEFT JOIN UserWarehouses uw ON w.id = uw.warehouse_id AND uw.user_id = @p1
			WHERE w.is_deleted = 0 AND w.is_active = 1
			ORDER BY w.is_main DESC, w.id ASC
		`

		rows, err := db.QueryContext(r.Context(), query, userID)
		if err != nil {
			http.Error(w, "فشل في جلب صلاحيات المخازن للمستخدم", http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		details := []models.UserWarehouseDetail{}

		for rows.Next() {
			var d models.UserWarehouseDetail
			var codeNull sql.NullString
			var hasAccessInt int

			err := rows.Scan(&d.WarehouseID, &d.WarehouseName, &codeNull, &d.IsMain, &hasAccessInt)
			if err != nil {
				http.Error(w, "حدث خطأ أثناء قراءة بيانات الصلاحيات", http.StatusInternalServerError)
				return
			}

			if codeNull.Valid {
				d.Code = &codeNull.String
			}
			if !hasWarehouseAccess(r, d.WarehouseID) {
				continue
			}
			d.HasAccess = (hasAccessInt == 1)

			details = append(details, d)
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success":    true,
			"user_id":    userID,
			"warehouses": details,
		})
	}
}

// UpdateUserWarehousesHandler تحديث صلاحيات المخازن للمستخدم بالتزامن (Sync)
func UpdateUserWarehousesHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			UserID       int   `json:"user_id"`
			WarehouseIDs []int `json:"warehouse_ids"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}

		if req.UserID <= 0 || req.WarehouseIDs == nil || len(req.WarehouseIDs) > 1000 {
			http.Error(w, "معرف المستخدم مطلوب", http.StatusBadRequest)
			return
		}

		// البدء بمعاملة داتابيز (Transaction) لضمان الأمان
		tx, err := db.BeginTx(r.Context(), nil)
		if err != nil {
			http.Error(w, "فشل في بدء عملية الحفظ", http.StatusInternalServerError)
			return
		}
		defer tx.Rollback()
		if _, ok := lockTarget(w, r, tx, req.UserID, false); !ok {
			return
		}
		if !saveWarehouses(w, r, tx, req.UserID, req.WarehouseIDs) {
			return
		}
		finishAccount(w, tx, req.UserID, "تم تحديث صلاحيات المخازن بنجاح")
	}
}

func saveWarehouses(w http.ResponseWriter, r *http.Request, tx *sql.Tx, id int, ids []int) bool {
	if len(ids) > 1000 {
		saleJSONError(w, 400, "عدد المخازن غير صالح")
		return false
	}
	for _, wh := range ids {
		if wh <= 0 || !hasWarehouseAccess(r, wh) {
			forbidWarehouse(w)
			return false
		}
	}

	// 1. مسح الصلاحيات القديمة لهذا المستخدم
	_, err := tx.Exec("DELETE FROM UserWarehouses WHERE user_id = @p1", id)
	if err != nil {
		http.Error(w, "فشل في تحديث الصلاحيات القديمة", http.StatusInternalServerError)
		return false
	}

	// 2. إضافة الصلاحيات الجديدة المحددة
	if len(ids) > 0 {
		insertStmt, err := tx.Prepare("INSERT INTO UserWarehouses (user_id, warehouse_id) VALUES (@p1, @p2)")
		if err != nil {
			http.Error(w, "فشل في تجهيز استعلام الحفظ", http.StatusInternalServerError)
			return false
		}
		defer insertStmt.Close()

		for _, whID := range ids {
			_, err = insertStmt.Exec(id, whID)
			if err != nil {
				http.Error(w, "فشل في حفظ المخزن المصرح: "+strconv.Itoa(whID), http.StatusInternalServerError)
				return false
			}
		}
	}

	return true
}
