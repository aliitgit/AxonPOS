package handlers

import (
	"casher/models"
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
)

// GetUnitsHandler جلب جميع الوحدات غير المحذوفة
func GetUnitsHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		query := `
			SELECT id, name, is_deleted, created_at 
			FROM Units 
			WHERE is_deleted = 0 
			ORDER BY id DESC
		`

		rows, err := db.QueryContext(r.Context(), query)
		if err != nil {
			http.Error(w, "فشل في جلب الوحدات من قاعدة البيانات", http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		units := []models.Unit{}

		for rows.Next() {
			var u models.Unit
			err := rows.Scan(&u.ID, &u.Name, &u.IsDeleted, &u.CreatedAt)
			if err != nil {
				http.Error(w, "حدث خطأ أثناء قراءة بيانات الوحدات", http.StatusInternalServerError)
				return
			}
			units = append(units, u)
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"units":   units,
		})
	}
}

// CreateUnitHandler إضافة وحدة قياس جديدة
func CreateUnitHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Name string `json:"name"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}

		if !nameOK(w, &req.Name, 50) {
			return
		}

		query := `
			INSERT INTO Units (name, is_deleted)
			OUTPUT INSERTED.id, INSERTED.created_at
			VALUES (@p1, 0)
		`

		var newID int
		var createdAt string
		err := db.QueryRowContext(r.Context(), query, req.Name).Scan(&newID, &createdAt)
		if err != nil {
			http.Error(w, "فشل في حفظ الوحدة", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم إضافة الوحدة بنجاح",
			"id":      newID,
		})
	}
}

// UpdateUnitHandler تحديث وحدة قياس موجودة
func UpdateUnitHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idStr := r.URL.Query().Get("id")
		if idStr == "" {
			http.Error(w, "معرف الوحدة مطلوب", http.StatusBadRequest)
			return
		}

		id, err := strconv.Atoi(idStr)
		if err != nil {
			http.Error(w, "معرف الوحدة غير صالح", http.StatusBadRequest)
			return
		}

		var req struct {
			Name string `json:"name"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}
		if !nameOK(w, &req.Name, 50) {
			return
		}

		query := `UPDATE Units SET name = @p1 WHERE id = @p2 AND is_deleted = 0`
		result, err := db.ExecContext(r.Context(), query, req.Name, id)
		if err != nil {
			http.Error(w, "فشل في تحديث الوحدة", http.StatusInternalServerError)
			return
		}
		if n, e := result.RowsAffected(); e != nil || n == 0 {
			saleJSONError(w, 404, "السجل غير موجود أو محذوف")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم تحديث الوحدة بنجاح",
		})
	}
}

// DeleteUnitHandler الحذف الناعم (Soft Delete) للوحدة
func DeleteUnitHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idStr := r.URL.Query().Get("id")
		if idStr == "" {
			http.Error(w, "معرف الوحدة مطلوب", http.StatusBadRequest)
			return
		}

		id, err := strconv.Atoi(idStr)
		if err != nil {
			http.Error(w, "معرف الوحدة غير صالح", http.StatusBadRequest)
			return
		}

		query := `UPDATE Units SET is_deleted = 1 WHERE id = @p1 AND is_deleted=0`
		result, err := db.ExecContext(r.Context(), query, id)
		if err != nil {
			http.Error(w, "فشل في حذف الوحدة", http.StatusInternalServerError)
			return
		}
		if n, e := result.RowsAffected(); e != nil || n == 0 {
			saleJSONError(w, 404, "السجل غير موجود أو محذوف")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم حذف الوحدة بنجاح",
		})
	}
}
