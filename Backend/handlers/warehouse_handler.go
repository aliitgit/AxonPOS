package handlers

import (
	"casher/models"
	"database/sql"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
)

// GetWarehousesHandler جلب المخازن بناءً على صلاحيات المستخدم

// GetWarehousesHandler جلب المخازن بناءً على صلاحيات المستخدم
func GetWarehousesHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {

		userID, _ := r.Context().Value("user_id").(int)
		roleID, _ := r.Context().Value("role_id").(int)

		var query string
		var rows *sql.Rows
		var err error

		// 2. الشرط الحاسم: المدير الفعلي فقط هو من لديه roleID == 1
		if roleID == 1 {
			// إذا كان مديراً، جلب كافة المخازن
			query = `
				SELECT id, name, code, address, phone, manager_name, is_main, is_active, is_deleted, created_at 
				FROM Warehouses 
				WHERE is_deleted = 0 
				ORDER BY is_main DESC, id DESC
			`
			rows, err = db.QueryContext(r.Context(), query)
		} else {
			// إذا لم يكن مديراً (مستخدم عادي أو كاشير)، جلب المخازن المصرح له بها فقط عبر جدول UserWarehouses
			query = `
				SELECT DISTINCT w.id, w.name, w.code, w.address, w.phone, w.manager_name, w.is_main, w.is_active, w.is_deleted, w.created_at 
				FROM Warehouses w
				INNER JOIN UserWarehouses uw ON w.id = uw.warehouse_id
				WHERE w.is_deleted = 0 AND w.is_active = 1 AND uw.user_id = @p1
				ORDER BY w.is_main DESC, id DESC
			`
			rows, err = db.QueryContext(r.Context(), query, userID)
		}

		if err != nil {
			log.Printf("❌ Database Error in GetWarehouses: %T", err)
			http.Error(w, "فشل في جلب المخازن من قاعدة البيانات", http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		warehouses := []models.Warehouse{}

		for rows.Next() {
			var wh models.Warehouse
			var codeNull, addressNull, phoneNull, managerNull sql.NullString

			err := rows.Scan(
				&wh.ID,
				&wh.Name,
				&codeNull,
				&addressNull,
				&phoneNull,
				&managerNull,
				&wh.IsMain,
				&wh.IsActive,
				&wh.IsDeleted,
				&wh.CreatedAt,
			)
			if err != nil {
				http.Error(w, "حدث خطأ أثناء قراءة بيانات المخازن", http.StatusInternalServerError)
				return
			}

			if codeNull.Valid {
				wh.Code = &codeNull.String
			}
			if addressNull.Valid {
				wh.Address = &addressNull.String
			}
			if phoneNull.Valid {
				wh.Phone = &phoneNull.String
			}
			if managerNull.Valid {
				wh.ManagerName = &managerNull.String
			}

			warehouses = append(warehouses, wh)
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success":    true,
			"warehouses": warehouses,
		})
	}
}

// CreateWarehouseHandler إضافة مخزن جديد
func CreateWarehouseHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Name        string  `json:"name"`
			Code        *string `json:"code"`
			Address     *string `json:"address"`
			Phone       *string `json:"phone"`
			ManagerName *string `json:"manager_name"`
			IsMain      bool    `json:"is_main"`
			IsActive    bool    `json:"is_active"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}

		if !nameOK(w, &req.Name, 150) || !optionalText(w, req.Phone, 50, "رقم الهاتف") || !optionalText(w, req.Address, 255, "العنوان") || !optionalText(w, req.Code, 50, "رمز المخزن") || !optionalText(w, req.ManagerName, 100, "اسم المسؤول") {
			return
		}

		// إذا تم تعيين هذا المخزن كـ رئيسي (is_main = true)، يمكننا اختيارياً إلغاء تفعيل الـ is_main من المخازن الأخرى
		tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
		if err != nil {
			w.WriteHeader(500)
			return
		}
		defer tx.Rollback()
		if req.IsMain {
			if !admin(r) {
				forbidWarehouse(w)
				return
			}
			if _, err = tx.Exec("UPDATE Warehouses SET is_main=0"); err != nil {
				w.WriteHeader(500)
				return
			}
		}

		query := `
			INSERT INTO Warehouses (name, code, address, phone, manager_name, is_main, is_active, is_deleted)
			OUTPUT INSERTED.id, INSERTED.created_at
			VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, 0)
		`

		var newID int
		var createdAt string
		err = tx.QueryRow(query, req.Name, req.Code, req.Address, req.Phone, req.ManagerName, req.IsMain, req.IsActive).Scan(&newID, &createdAt)
		if err != nil {
			http.Error(w, "فشل في حفظ المخزن", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		if tx.Commit() != nil {
			w.WriteHeader(500)
			return
		}
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم إضافة المخزن بنجاح",
			"id":      newID,
		})
	}
}

// UpdateWarehouseHandler تحديث بيانات مخزن موجود
func UpdateWarehouseHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idStr := r.URL.Query().Get("id")
		if idStr == "" {
			http.Error(w, "معرف المخزن مطلوب", http.StatusBadRequest)
			return
		}

		id, err := strconv.Atoi(idStr)
		if err != nil {
			http.Error(w, "معرف المخزن غير صالح", http.StatusBadRequest)
			return
		}

		var req struct {
			Name        string  `json:"name"`
			Code        *string `json:"code"`
			Address     *string `json:"address"`
			Phone       *string `json:"phone"`
			ManagerName *string `json:"manager_name"`
			IsMain      bool    `json:"is_main"`
			IsActive    bool    `json:"is_active"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}
		if !nameOK(w, &req.Name, 150) || !optionalText(w, req.Phone, 50, "رقم الهاتف") || !optionalText(w, req.Address, 255, "العنوان") || !optionalText(w, req.Code, 50, "رمز المخزن") || !optionalText(w, req.ManagerName, 100, "اسم المسؤول") {
			return
		}

		tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
		if err != nil {
			w.WriteHeader(500)
			return
		}
		defer tx.Rollback()
		if req.IsMain {
			if !admin(r) {
				forbidWarehouse(w)
				return
			}
			if _, err = tx.Exec("UPDATE Warehouses SET is_main=0"); err != nil {
				w.WriteHeader(500)
				return
			}
		}

		query := `
			UPDATE Warehouses 
			SET name = @p1, code = @p2, address = @p3, phone = @p4, manager_name = @p5, is_main = @p6, is_active = @p7 
			WHERE id = @p8 AND is_deleted = 0
		`

		if !hasWarehouseAccess(r, id) {
			forbidWarehouse(w)
			return
		}
		result, err := tx.Exec(query, req.Name, req.Code, req.Address, req.Phone, req.ManagerName, req.IsMain, req.IsActive, id)
		if err != nil {
			http.Error(w, "فشل في تحديث المخزن", http.StatusInternalServerError)
			return
		}
		if n, e := result.RowsAffected(); e != nil || n != 1 {
			saleJSONError(w, 404, "المخزن غير موجود")
			return
		}
		if tx.Commit() != nil {
			w.WriteHeader(500)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم تحديث المخزن بنجاح",
		})
	}
}

// DeleteWarehouseHandler الحذف الناعم (Soft Delete) للمخزن
func DeleteWarehouseHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idStr := r.URL.Query().Get("id")
		if idStr == "" {
			http.Error(w, "معرف المخزن مطلوب", http.StatusBadRequest)
			return
		}

		id, err := strconv.Atoi(idStr)
		if err != nil {
			http.Error(w, "معرف المخزن غير صالح", http.StatusBadRequest)
			return
		}

		if !hasWarehouseAccess(r, id) {
			forbidWarehouse(w)
			return
		}
		query := `UPDATE Warehouses SET is_deleted = 1 WHERE id = @p1 AND is_deleted=0`

		result, err := db.ExecContext(r.Context(), query, id)
		if err != nil {
			http.Error(w, "فشل في حذف المخزن", http.StatusInternalServerError)
			return
		}
		if n, e := result.RowsAffected(); e != nil || n == 0 {
			saleJSONError(w, 404, "السجل غير موجود أو محذوف")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم حذف المخزن بنجاح",
		})
	}
}
