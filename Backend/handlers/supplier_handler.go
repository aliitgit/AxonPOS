package handlers

import (
	"casher/models" // عدل مسار المشروع حسب الحاجة
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
)

// GetSuppliersHandler جلب جميع الموردين غير المحذوفين
func GetSuppliersHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		query := `
			SELECT id, name, phone, address, is_active, is_deleted, created_at 
			FROM Suppliers 
			WHERE is_deleted = 0 
			ORDER BY id DESC
		`

		rows, err := db.QueryContext(r.Context(), query)
		if err != nil {
			http.Error(w, "فشل في جلب الموردين من قاعدة البيانات", http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		suppliers := []models.Supplier{}

		for rows.Next() {
			var sup models.Supplier
			var phoneNull, addressNull sql.NullString

			err := rows.Scan(
				&sup.ID,
				&sup.Name,
				&phoneNull,
				&addressNull,
				&sup.IsActive,
				&sup.IsDeleted,
				&sup.CreatedAt,
			)
			if err != nil {
				http.Error(w, "حدث خطأ أثناء قراءة بيانات الموردين", http.StatusInternalServerError)
				return
			}

			if phoneNull.Valid {
				sup.Phone = &phoneNull.String
			} else {
				sup.Phone = nil
			}

			if addressNull.Valid {
				sup.Address = &addressNull.String
			} else {
				sup.Address = nil
			}

			if !grant(r, "VIEW_SUPPLIERS") && !grant(r, "MANAGE_SUPPLIERS") {
				sup.Phone = nil
				sup.Address = nil
			}
			suppliers = append(suppliers, sup)
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success":   true,
			"suppliers": suppliers,
		})
	}
}

// CreateSupplierHandler إضافة مورد جديد
func CreateSupplierHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Name     string  `json:"name"`
			Phone    *string `json:"phone"`
			Address  *string `json:"address"`
			IsActive bool    `json:"is_active"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}

		if !nameOK(w, &req.Name, 150) || !optionalText(w, req.Phone, 50, "رقم الهاتف") || !optionalText(w, req.Address, 255, "العنوان") {
			return
		}

		query := `
			INSERT INTO Suppliers (name, phone, address, is_active, is_deleted)
			OUTPUT INSERTED.id, INSERTED.created_at
			VALUES (@p1, @p2, @p3, @p4, 0)
		`

		var newID int
		var createdAt string
		err := db.QueryRowContext(r.Context(), query, req.Name, req.Phone, req.Address, req.IsActive).Scan(&newID, &createdAt)
		if err != nil {
			http.Error(w, "فشل في حفظ المورد", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم إضافة المورد بنجاح",
			"id":      newID,
		})
	}
}

// UpdateSupplierHandler تحديث بيانات مورد موجود
func UpdateSupplierHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idStr := r.URL.Query().Get("id")
		if idStr == "" {
			http.Error(w, "معرف المورد مطلوب", http.StatusBadRequest)
			return
		}

		id, err := strconv.Atoi(idStr)
		if err != nil {
			http.Error(w, "معرف المورد غير صالح", http.StatusBadRequest)
			return
		}

		var req struct {
			Name     string  `json:"name"`
			Phone    *string `json:"phone"`
			Address  *string `json:"address"`
			IsActive bool    `json:"is_active"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}
		if !nameOK(w, &req.Name, 150) || !optionalText(w, req.Phone, 50, "رقم الهاتف") || !optionalText(w, req.Address, 255, "العنوان") {
			return
		}

		query := `
			UPDATE Suppliers 
			SET name = @p1, phone = @p2, address = @p3, is_active = @p4 
			WHERE id = @p5 AND is_deleted = 0
		`

		result, err := db.ExecContext(r.Context(), query, req.Name, req.Phone, req.Address, req.IsActive, id)
		if err != nil {
			http.Error(w, "فشل في تحديث المورد", http.StatusInternalServerError)
			return
		}
		if n, e := result.RowsAffected(); e != nil || n == 0 {
			saleJSONError(w, 404, "السجل غير موجود أو محذوف")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم تحديث المورد بنجاح",
		})
	}
}

// DeleteSupplierHandler الحذف الناعم (Soft Delete) للمورد
func DeleteSupplierHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idStr := r.URL.Query().Get("id")
		if idStr == "" {
			http.Error(w, "معرف المورد مطلوب", http.StatusBadRequest)
			return
		}

		id, err := strconv.Atoi(idStr)
		if err != nil {
			http.Error(w, "معرف المورد غير صالح", http.StatusBadRequest)
			return
		}

		query := `UPDATE Suppliers SET is_deleted = 1 WHERE id = @p1 AND is_deleted=0`

		result, err := db.ExecContext(r.Context(), query, id)
		if err != nil {
			http.Error(w, "فشل في حذف المورد", http.StatusInternalServerError)
			return
		}
		if n, e := result.RowsAffected(); e != nil || n == 0 {
			saleJSONError(w, 404, "السجل غير موجود أو محذوف")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم حذف المورد بنجاح",
		})
	}
}
