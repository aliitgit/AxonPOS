package handlers

import (
	"casher/models" // استبدل مسار المشروع بالمسار الصحيح لديك
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
)

// GetCategoriesHandler جلب جميع الأصناف غير المحذوفة
func GetCategoriesHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		query := `
			SELECT id, name, sort_order, is_favorite, color, is_active, is_deleted, created_at 
			FROM Categories 
			WHERE is_deleted = 0 
			ORDER BY sort_order ASC, id DESC
		`

		rows, err := db.QueryContext(r.Context(), query)
		if err != nil {
			http.Error(w, "فشل في جلب الأصناف من قاعدة البيانات", http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		categories := []models.Category{}

		for rows.Next() {
			var cat models.Category
			var colorNull sql.NullString

			err := rows.Scan(
				&cat.ID,
				&cat.Name,
				&cat.SortOrder,
				&cat.IsFavorite,
				&colorNull,
				&cat.IsActive,
				&cat.IsDeleted,
				&cat.CreatedAt,
			)
			if err != nil {
				http.Error(w, "حدث خطأ أثناء قراءة بيانات الأصناف", http.StatusInternalServerError)
				return
			}

			if colorNull.Valid {
				cat.Color = &colorNull.String
			} else {
				cat.Color = nil
			}

			categories = append(categories, cat)
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success":    true,
			"categories": categories,
		})
	}
}

// CreateCategoryHandler إضافة صنف جديد
func CreateCategoryHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Name       string  `json:"name"`
			SortOrder  int     `json:"sort_order"`
			IsFavorite bool    `json:"is_favorite"`
			Color      *string `json:"color"`
			IsActive   bool    `json:"is_active"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}

		if !nameOK(w, &req.Name, 150) || !optionalText(w, req.Color, 20, "اللون") {
			return
		}
		if req.SortOrder < -2147483648 || req.SortOrder > 2147483647 {
			saleJSONError(w, 400, "رقم الترتيب غير صالح")
			return
		}

		// إدخال الصنف وإرجاع الـ ID المُنشأ حديثاً في SQL Server باستخدام OUTPUT INSERTED.id
		query := `
			INSERT INTO Categories (name, sort_order, is_favorite, color, is_active, is_deleted)
			OUTPUT INSERTED.id, INSERTED.created_at
			VALUES (@p1, @p2, @p3, @p4, @p5, 0)
		`

		var newID int
		var createdAt string
		err := db.QueryRowContext(r.Context(), query, req.Name, req.SortOrder, req.IsFavorite, req.Color, req.IsActive).Scan(&newID, &createdAt)
		if err != nil {
			http.Error(w, "فشل في حفظ الصنف", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم إضافة الصنف بنجاح",
			"id":      newID,
		})
	}
}

// UpdateCategoryHandler تحديث بيانات صنف موجود
func UpdateCategoryHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// استخراج الـ id من الـ URL (مثلاً /api/categories/5)
		idStr := r.URL.Query().Get("id") // أو يمكنك التقاطها عبر الـ Router المعتمد لديك إذا كنت تستخدم mux أو chi
		if idStr == "" {
			http.Error(w, "معرف الصنف مطلوب", http.StatusBadRequest)
			return
		}

		id, err := strconv.Atoi(idStr)
		if err != nil {
			http.Error(w, "معرف الصنف غير صالح", http.StatusBadRequest)
			return
		}

		var req struct {
			Name       string  `json:"name"`
			SortOrder  int     `json:"sort_order"`
			IsFavorite bool    `json:"is_favorite"`
			Color      *string `json:"color"`
			IsActive   bool    `json:"is_active"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}
		if !nameOK(w, &req.Name, 150) || !optionalText(w, req.Color, 20, "اللون") {
			return
		}
		if req.SortOrder < -2147483648 || req.SortOrder > 2147483647 {
			saleJSONError(w, 400, "رقم الترتيب غير صالح")
			return
		}

		query := `
			UPDATE Categories 
			SET name = @p1, sort_order = @p2, is_favorite = @p3, color = @p4, is_active = @p5 
			WHERE id = @p6 AND is_deleted = 0
		`

		result, err := db.ExecContext(r.Context(), query, req.Name, req.SortOrder, req.IsFavorite, req.Color, req.IsActive, id)
		if err != nil {
			http.Error(w, "فشل في تحديث الصنف", http.StatusInternalServerError)
			return
		}
		if n, e := result.RowsAffected(); e != nil || n == 0 {
			saleJSONError(w, 404, "السجل غير موجود أو محذوف")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم تحديث الصنف بنجاح",
		})
	}
}

// DeleteCategoryHandler الحذف الناعم (Soft Delete) للصنف
func DeleteCategoryHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idStr := r.URL.Query().Get("id")
		if idStr == "" {
			http.Error(w, "معرف الصنف مطلوب", http.StatusBadRequest)
			return
		}

		id, err := strconv.Atoi(idStr)
		if err != nil {
			http.Error(w, "معرف الصنف غير صالح", http.StatusBadRequest)
			return
		}

		// تطبيق الحذف الناعم بتغيير is_deleted إلى 1 بدلاً من الحذف النهائي من الجدول
		query := `UPDATE Categories SET is_deleted = 1 WHERE id = @p1 AND is_deleted=0`

		result, err := db.ExecContext(r.Context(), query, id)
		if err != nil {
			http.Error(w, "فشل في حذف الصنف", http.StatusInternalServerError)
			return
		}
		if n, e := result.RowsAffected(); e != nil || n == 0 {
			saleJSONError(w, 404, "السجل غير موجود أو محذوف")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم حذف الصنف بنجاح",
		})
	}
}
