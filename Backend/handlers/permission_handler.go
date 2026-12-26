package handlers

import (
	"casher/models" // استبدل مسار المشروع بالمسار الصحيح لديك
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
)

// GetPermissions متوافقة مع net/http العادية
func GetPermissions(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		query := `SELECT id, code, description FROM Permissions`

		rows, err := db.QueryContext(r.Context(), query)
		if err != nil {
			http.Error(w, "فشل في جلب الصلاحيات من قاعدة البيانات", http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		permissions := []models.Permission{}

		for rows.Next() {
			var p models.Permission
			var descriptionNull sql.NullString

			err := rows.Scan(&p.ID, &p.Code, &descriptionNull)
			if err != nil {
				http.Error(w, "حدث خطأ أثناء قراءة البيانات", http.StatusInternalServerError)
				return
			}

			if descriptionNull.Valid {
				p.Description = &descriptionNull.String
			} else {
				p.Description = nil
			}

			permissions = append(permissions, p)
		}

		// إرجاع النتيجة بصيغة JSON باستخدام مكتبة Go القياسية
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success":     true,
			"permissions": permissions,
		})
	}
}

// GetUserPermissions جلب صلاحيات المستخدم مع دعم SQL Server
func GetUserPermissions(ctx context.Context, db *sql.DB, userID int, roleID int) ([]string, error) {
	var query string
	var rows *sql.Rows
	var err error

	if roleID == 1 {
		query = `SELECT code FROM Permissions`
		rows, err = db.QueryContext(ctx, query)
	} else {
		// استخدام @p1 بدلاً من ?
		query = `
            SELECT p.code 
            FROM Permissions p
            JOIN UserPermissions up ON p.id = up.permission_id
            WHERE up.user_id = @p1
        `
		rows, err = db.QueryContext(ctx, query, userID)
	}

	if err != nil {
		return nil, err
	}
	defer rows.Close()

	permissions := []string{}
	for rows.Next() {
		var code string
		if err := rows.Scan(&code); err != nil {
			return nil, err
		}
		permissions = append(permissions, code)
	}

	return permissions, rows.Err()
}

// /
func GetUserPermissionsHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userIDStr := r.URL.Query().Get("userId")
		if userIDStr == "" {
			http.Error(w, "معرف المستخدم مطلوب", http.StatusBadRequest)
			return
		}

		userID, err := strconv.Atoi(userIDStr)
		if err != nil {
			http.Error(w, "معرف المستخدم غير صالح", http.StatusBadRequest)
			return
		}

		// جلب دور المستخدم للتأكد (إذا كان مديراً أو مستخدماً عادياً)
		var roleID int
		err = db.QueryRowContext(r.Context(), "SELECT role_id FROM Users WHERE id = @p1", userID).Scan(&roleID)
		if err != nil {
			saleJSONError(w, 404, "المستخدم غير موجود")
			return
		}

		// استخدام دالة GetUserPermissions التي أنشأناها مسبقاً
		permissions, err := GetUserPermissions(r.Context(), db, userID, roleID)
		if err != nil {
			http.Error(w, "فشل في جلب صلاحيات المستخدم", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success":     true,
			"permissions": permissions,
		})
	}
}

func savePermissions(w http.ResponseWriter, r *http.Request, tx *sql.Tx, id, role int, codes []string) bool {
	if _, err := tx.Exec("DELETE FROM dbo.UserPermissions WHERE user_id=@p1", id); err != nil {
		w.WriteHeader(500)
		return false
	}
	if role == 1 {
		if _, err := tx.Exec("INSERT dbo.UserPermissions(user_id,permission_id) SELECT @p1,id FROM dbo.Permissions", id); err != nil {
			w.WriteHeader(500)
			return false
		}
		return true
	}
	for _, code := range codes {
		if !grant(r, code) {
			saleJSONError(w, 403, "لا يمكن منح صلاحية خارج نطاقك")
			return false
		}
		res, err := tx.Exec("INSERT dbo.UserPermissions(user_id,permission_id) SELECT @p1,id FROM dbo.Permissions WHERE code COLLATE Latin1_General_100_BIN2=@p2", id, code)
		if err != nil {
			w.WriteHeader(500)
			return false
		}
		if n, err := res.RowsAffected(); err != nil || n != 1 {
			saleJSONError(w, 400, "صلاحية غير معروفة")
			return false
		}
	}
	return true
}

func UpdateUserPermissionsHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			UserID       int      `json:"userId"`
			RoleID       int      `json:"role_id"`
			Permissions  []string `json:"permissions"`
			WarehouseIDs []int    `json:"warehouse_ids"`
		}
		if json.NewDecoder(r.Body).Decode(&req) != nil || req.UserID <= 0 || req.RoleID <= 0 || req.Permissions == nil || len(req.Permissions) > 512 {
			saleJSONError(w, 400, "بيانات غير صالحة")
			return
		}
		tx, err := db.BeginTx(r.Context(), nil)
		if err != nil {
			w.WriteHeader(500)
			return
		}
		defer tx.Rollback()
		old, ok := lockTarget(w, r, tx, req.UserID, false)
		if !ok {
			return
		}
		if old != req.RoleID && !admin(r) {
			saleJSONError(w, 403, "تغيير الدور يتطلب صلاحية المدير")
			return
		}
		if _, err = tx.Exec("UPDATE dbo.Users SET role_id=@p1 WHERE id=@p2", req.RoleID, req.UserID); err != nil {
			w.WriteHeader(500)
			return
		}
		if old == 1 && req.RoleID != 1 && !ensureAdministrator(w, tx) {
			return
		}
		if !savePermissions(w, r, tx, req.UserID, req.RoleID, req.Permissions) {
			return
		}
		if req.WarehouseIDs != nil && !saveWarehouses(w, r, tx, req.UserID, req.WarehouseIDs) {
			return
		}
		finishAccount(w, tx, req.UserID, "تم تحديث دور وصلاحيات المستخدم بنجاح")
	}
}
