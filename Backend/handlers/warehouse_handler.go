package handlers

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
	"casher/models"
	"log"
)



// GetWarehousesHandler جلب المخازن بناءً على صلاحيات المستخدم


// GetWarehousesHandler جلب المخازن بناءً على صلاحيات المستخدم
func GetWarehousesHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		
		// 1. فحص وفحص ما يرسله الـ Middleware تماماً في الـ Context
		rawUser := r.Context().Value("user_id")
		rawRole := r.Context().Value("role_id")
		
		// 🔍 اطبع هذه الجملة في تيرمنال الـ Go لمعرفة ما يتم استقباله
		// log.Printf("🔍 [DEBUG] Context -> user_id: %v (Type: %T) | role_id: %v (Type: %T)", rawUser, rawUser, rawRole, rawRole)

		var userID int
		if rawUser != nil {
			switch v := rawUser.(type) {
			case int:
				userID = v
			case float64:
				userID = int(v)
			case int64:
				userID = int(v)
			}
		}

		var roleID int = 0 // 👈 اجعل القيمة الافتراضية 0 (وليس 1) لتفادي اعتبار الجميع مدراء بالخطأ
		if rawRole != nil {
			switch v := rawRole.(type) {
			case int:
				roleID = v
			case float64:
				roleID = int(v)
			case int64:
				roleID = int(v)
			}
		}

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
			rows, err = db.Query(query)
		} else {
			// إذا لم يكن مديراً (مستخدم عادي أو كاشير)، جلب المخازن المصرح له بها فقط عبر جدول UserWarehouses
			query = `
				SELECT DISTINCT w.id, w.name, w.code, w.address, w.phone, w.manager_name, w.is_main, w.is_active, w.is_deleted, w.created_at 
				FROM Warehouses w
				INNER JOIN UserWarehouses uw ON w.id = uw.warehouse_id
				WHERE w.is_deleted = 0 AND w.is_active = 1 AND uw.user_id = @p1
				ORDER BY w.is_main DESC, id DESC
			`
			rows, err = db.Query(query, userID)
		}

		if err != nil {
			log.Printf("❌ Database Error in GetWarehouses: %v", err)
			http.Error(w, "فشل في جلب المخازن من قاعدة البيانات: "+err.Error(), http.StatusInternalServerError)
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

			if codeNull.Valid { wh.Code = &codeNull.String }
			if addressNull.Valid { wh.Address = &addressNull.String }
			if phoneNull.Valid { wh.Phone = &phoneNull.String }
			if managerNull.Valid { wh.ManagerName = &managerNull.String }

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

		if req.Name == "" {
			http.Error(w, "اسم المخزن مطلوب", http.StatusBadRequest)
			return
		}

		// إذا تم تعيين هذا المخزن كـ رئيسي (is_main = true)، يمكننا اختيارياً إلغاء تفعيل الـ is_main من المخازن الأخرى
		if req.IsMain {
			_, _ = db.Exec("UPDATE Warehouses SET is_main = 0")
		}

		query := `
			INSERT INTO Warehouses (name, code, address, phone, manager_name, is_main, is_active, is_deleted)
			OUTPUT INSERTED.id, INSERTED.created_at
			VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, 0)
		`

		var newID int
		var createdAt string
		err := db.QueryRow(query, req.Name, req.Code, req.Address, req.Phone, req.ManagerName, req.IsMain, req.IsActive).Scan(&newID, &createdAt)
		if err != nil {
			http.Error(w, "فشل في حفظ المخزن: "+err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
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

		if req.IsMain {
			_, _ = db.Exec("UPDATE Warehouses SET is_main = 0")
		}

		query := `
			UPDATE Warehouses 
			SET name = @p1, code = @p2, address = @p3, phone = @p4, manager_name = @p5, is_main = @p6, is_active = @p7 
			WHERE id = @p8 AND is_deleted = 0
		`

		_, err = db.Exec(query, req.Name, req.Code, req.Address, req.Phone, req.ManagerName, req.IsMain, req.IsActive, id)
		if err != nil {
			http.Error(w, "فشل في تحديث المخزن: "+err.Error(), http.StatusInternalServerError)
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

		query := `UPDATE Warehouses SET is_deleted = 1 WHERE id = @p1`

		_, err = db.Exec(query, id)
		if err != nil {
			http.Error(w, "فشل في حذف المخزن: "+err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم حذف المخزن بنجاح",
		})
	}
}