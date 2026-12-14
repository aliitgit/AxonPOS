package handlers

import (
    "database/sql"
    "encoding/json"
    "net/http"
    "strconv"
    "casher/models" // استبدل مسار المشروع بالمسار الصحيح لديك
)

// GetPermissions متوافقة مع net/http العادية
func GetPermissions(db *sql.DB) http.HandlerFunc {
    return func(w http.ResponseWriter, r *http.Request) {
        query := `SELECT id, code, description FROM Permissions`
        
        rows, err := db.Query(query)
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
func GetUserPermissions(db *sql.DB, userID int, roleID int) ([]string, error) {
    var query string
    var rows *sql.Rows
    var err error

    if roleID == 1 {
        query = `SELECT code FROM Permissions`
        rows, err = db.Query(query)
    } else {
        // استخدام @p1 بدلاً من ?
        query = `
            SELECT p.code 
            FROM Permissions p
            JOIN UserPermissions up ON p.id = up.permission_id
            WHERE up.user_id = @p1
        `
        rows, err = db.Query(query, userID)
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

    return permissions, nil
}


///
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
        err = db.QueryRow("SELECT role_id FROM Users WHERE id = @p1", userID).Scan(&roleID)
        if err != nil {
            roleID = 2 // افتراضي
        }

        // استخدام دالة GetUserPermissions التي أنشأناها مسبقاً
        permissions, err := GetUserPermissions(db, userID, roleID)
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








// SaveUserPermissions حفظ الصلاحيات مع دعم SQL Server
func SaveUserPermissions(db *sql.DB, userID int, permissionCodes []string) error {
    tx, err := db.Begin()
    if err != nil {
        return err
    }
    defer tx.Rollback()

    // استخدام @p1 بدلاً من ?
    _, err = tx.Exec("DELETE FROM UserPermissions WHERE user_id = @p1", userID)
    if err != nil {
        return err
    }

    for _, code := range permissionCodes {
        var permID int
        // استخدام @p1 بدلاً من ?
        err := tx.QueryRow("SELECT id FROM Permissions WHERE code = @p1", code).Scan(&permID)
        if err == nil {
            // استخدام @p1, @p2 بدلاً من ?
            _, err = tx.Exec("INSERT INTO UserPermissions (user_id, permission_id) VALUES (@p1, @p2)", userID, permID)
            if err != nil {
                return err
            }
        }
    }

    return tx.Commit()
}

// UpdateUserPermissionsHandler تحديث الدور والصلاحيات مع دعم SQL Server
// UpdateUserPermissionsHandler تحديث الدور والصلاحيات مع دعم SQL Server وتخصيص المدير
func UpdateUserPermissionsHandler(db *sql.DB) http.HandlerFunc {
    return func(w http.ResponseWriter, r *http.Request) {
        var req struct {
            UserID      int      `json:"userId"`
            RoleID      int      `json:"role_id"`
            Permissions []string `json:"permissions"`
        }

        if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
            http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
            return
        }

        if req.UserID == 0 {
            http.Error(w, "معرف المستخدم مطلوب", http.StatusBadRequest)
            return
        }

        // إذا كان الدور هو مدير النظام (RoleID == 1)، نجلب كافة صلاحيات النظام تلقائياً ونعينها له
        if req.RoleID == 1 {
            rows, err := db.Query("SELECT code FROM Permissions")
            if err == nil {
                defer rows.Close()
                req.Permissions = []string{}
                for rows.Next() {
                    var code string
                    if rows.Scan(&code) == nil {
                        req.Permissions = append(req.Permissions, code)
                    }
                }
            }
        }

        // 1. تحديث دور المستخدم في جدول Users باستخدام البارامترات المسماة لـ SQL Server
        _, err := db.Exec("UPDATE Users SET role_id = @p1 WHERE id = @p2", req.RoleID, req.UserID)
        if err != nil {
            println("Error updating user role:", err.Error())
            http.Error(w, "فشل في تحديث دور المستخدم: "+err.Error(), http.StatusInternalServerError)
            return
        }

        // 2. تحديث الصلاحيات في جدول UserPermissions (حذف القديم وإدخال الجديد)
        err = SaveUserPermissions(db, req.UserID, req.Permissions)
        if err != nil {
            println("Error saving permissions:", err.Error())
            http.Error(w, "فشل في حفظ الصلاحيات: "+err.Error(), http.StatusInternalServerError)
            return
        }

        w.Header().Set("Content-Type", "application/json")
        json.NewEncoder(w).Encode(map[string]interface{}{
            "success": true,
            "message": "تم تحديث دور وصلاحيات المستخدم بنجاح",
        })
    }
}