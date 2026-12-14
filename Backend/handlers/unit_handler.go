package handlers

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
	"casher/models"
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

		rows, err := db.Query(query)
		if err != nil {
			http.Error(w, "فشل في جلب الوحدات من قاعدة البيانات: "+err.Error(), http.StatusInternalServerError)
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

		if req.Name == "" {
			http.Error(w, "اسم الوحدة مطلوب", http.StatusBadRequest)
			return
		}

		query := `
			INSERT INTO Units (name, is_deleted)
			OUTPUT INSERTED.id, INSERTED.created_at
			VALUES (@p1, 0)
		`

		var newID int
		var createdAt string
		err := db.QueryRow(query, req.Name).Scan(&newID, &createdAt)
		if err != nil {
			http.Error(w, "فشل في حفظ الوحدة: "+err.Error(), http.StatusInternalServerError)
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

		query := `UPDATE Units SET name = @p1 WHERE id = @p2 AND is_deleted = 0`
		_, err = db.Exec(query, req.Name, id)
		if err != nil {
			http.Error(w, "فشل في تحديث الوحدة: "+err.Error(), http.StatusInternalServerError)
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

		query := `UPDATE Units SET is_deleted = 1 WHERE id = @p1`
		_, err = db.Exec(query, id)
		if err != nil {
			http.Error(w, "فشل في حذف الوحدة: "+err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم حذف الوحدة بنجاح",
		})
	}
}