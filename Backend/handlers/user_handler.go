package handlers

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"casher/models"

	"golang.org/x/crypto/bcrypt"
)

type UserHandler struct {
	DB *sql.DB
}

func NewUserHandler(db *sql.DB) *UserHandler {
	return &UserHandler{DB: db}
}

// جلب جميع المستخدمين غير المحذوفين
func (h *UserHandler) GetUsers(w http.ResponseWriter, r *http.Request) {
	rows, err := h.DB.Query(`
		SELECT id, username, full_name, role_id, is_active, default_password, created_at 
		FROM Users WHERE is_deleted = 0
	`)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	var users []models.User
	for rows.Next() {
		var u models.User
		if err := rows.Scan(&u.ID, &u.Username, &u.FullName, &u.RoleID, &u.IsActive, &u.DefaultPassword, &u.CreatedAt); err != nil {
			continue
		}
		users = append(users, u)
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(users)
}

// إضافة مستخدم جديد
// إضافة مستخدم جديد مع التحقق الكامل
// إضافة مستخدم جديد مع التحقق الكامل ومنح الصلاحيات تلقائياً إذا كان مديراً
func (h *UserHandler) CreateUser(w http.ResponseWriter, r *http.Request) {
    var u models.User
    if err := json.NewDecoder(r.Body).Decode(&u); err != nil {
        w.Header().Set("Content-Type", "application/json")
        w.WriteHeader(http.StatusBadRequest)
        json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "بيانات الطلب غير صالحة"})
        return
    }

    u.Username = strings.TrimSpace(u.Username)
    u.FullName = strings.TrimSpace(u.FullName)

    if u.Username == "" || u.FullName == "" || u.Password == "" {
        w.Header().Set("Content-Type", "application/json")
        w.WriteHeader(http.StatusBadRequest)
        json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "يرجى ملء جميع الحقول الإجبارية المطلوبة"})
        return
    }

    // تشفير كلمة المرور
    hashedPassword, err := bcrypt.GenerateFromPassword([]byte(u.Password), bcrypt.DefaultCost)
    if err != nil {
        w.Header().Set("Content-Type", "application/json")
        w.WriteHeader(http.StatusInternalServerError)
        json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "فشل تشفير كلمة المرور"})
        return
    }

    // بدء Transaction لضمان حفظ المستخدم والصلاحيات معاً بشكل متزامن وآمن
    tx, err := h.DB.Begin()
    if err != nil {
        w.Header().Set("Content-Type", "application/json")
        w.WriteHeader(http.StatusInternalServerError)
        json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "حدث خطأ في الاتصال بقاعدة البيانات"})
        return
    }
    defer tx.Rollback()

    // 1. إدخال المستخدم واسترجاع الـ ID الجديد الخاص به مباشرة باستخدام SQL Server (OUTPUT INSERTED.id)
    var userID int
    query := `
        INSERT INTO Users (username, full_name, password_hash, role_id, is_active, is_deleted, default_password, created_at)
        OUTPUT INSERTED.id
        VALUES (@p1, @p2, @p3, @p4, @p5, 0, 0, GETDATE())
    `
    err = tx.QueryRow(query, u.Username, u.FullName, string(hashedPassword), u.RoleID, u.IsActive).Scan(&userID)
    if err != nil {
        w.Header().Set("Content-Type", "application/json")
        // التقاط خطأ تكرار اسم المستخدم
        if strings.Contains(err.Error(), "Violation of UNIQUE KEY") || strings.Contains(err.Error(), "UQ_") || strings.Contains(err.Error(), "UNIQUE") {
            w.WriteHeader(http.StatusBadRequest)
            json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "اسم المستخدم مستخدم مسبقاً، يرجى اختيار اسم آخر"})
            return
        }
        w.WriteHeader(http.StatusInternalServerError)
        json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "حدث خطأ أثناء حفظ المستخدم في قاعدة البيانات"})
        return
    }

    // 2. التحقق مما إذا كان المستخدم الجديد مديراً (RoleID == 1)
    if u.RoleID == 1 {
        // جلب كافة الصلاحيات المتاحة في النظام وإضافتها للمستخدم تلقائياً في جدول UserPermissions
        rows, err := tx.Query("SELECT id FROM Permissions")
        if err == nil {
            defer rows.Close()
            for rows.Next() {
                var permID int
                if rows.Scan(&permID) == nil {
                    _, _ = tx.Exec("INSERT INTO UserPermissions (user_id, permission_id) VALUES (@p1, @p2)", userID, permID)
                }
            }
        }
    } else if len(u.Permissions) > 0 {
        // (اختياري) إذا تم إرسال صلاحيات مخصصة لمستخدم غير مدير
        for _, code := range u.Permissions {
            var permID int
            err := tx.QueryRow("SELECT id FROM Permissions WHERE code = @p1", code).Scan(&permID)
            if err == nil {
                _, _ = tx.Exec("INSERT INTO UserPermissions (user_id, permission_id) VALUES (@p1, @p2)", userID, permID)
            }
        }
    }

    // تأكيد المعاملة (Commit)
    if err := tx.Commit(); err != nil {
        w.Header().Set("Content-Type", "application/json")
        w.WriteHeader(http.StatusInternalServerError)
        json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "فشل تأكيد حفظ بيانات المستخدم والصلاحيات"})
        return
    }

    w.Header().Set("Content-Type", "application/json")
    w.WriteHeader(http.StatusCreated)
    json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "message": "تم إضافة المستخدم وتعيين صلاحياته بنجاح"})
}

// تعديل بيانات المستخدم مع التحقق
func (h *UserHandler) UpdateUser(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(r.URL.Path, "/")
	idStr := parts[len(parts)-1]
	id, err := strconv.Atoi(idStr)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "معرف المستخدم غير صالح"})
		return
	}

	var u models.User
	if err := json.NewDecoder(r.Body).Decode(&u); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "بيانات التعديل غير صالحة"})
		return
	}

	u.Username = strings.TrimSpace(u.Username)
	u.FullName = strings.TrimSpace(u.FullName)

	if u.Username == "" || u.FullName == "" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "اسم المستخدم والاسم الكامل حقول إجبارية"})
		return
	}

	var dbErr error
	if u.Password != "" {
		hashedPassword, _ := bcrypt.GenerateFromPassword([]byte(u.Password), bcrypt.DefaultCost)
		_, dbErr = h.DB.Exec(`
			UPDATE Users SET username = @p1, full_name = @p2, password_hash = @p3, role_id = @p4, is_active = @p5 
			WHERE id = @p6
		`, u.Username, u.FullName, string(hashedPassword), u.RoleID, u.IsActive, id)
	} else {
		_, dbErr = h.DB.Exec(`
			UPDATE Users SET username = @p1, full_name = @p2, role_id = @p3, is_active = @p4 
			WHERE id = @p5
		`, u.Username, u.FullName, u.RoleID, u.IsActive, id)
	}

	if dbErr != nil {
		w.Header().Set("Content-Type", "application/json")
		if strings.Contains(dbErr.Error(), "Violation of UNIQUE KEY") || strings.Contains(dbErr.Error(), "UQ_") || strings.Contains(dbErr.Error(), "UNIQUE") {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "اسم المستخدم مستخدم مسبقاً لمستخدم آخر"})
			return
		}
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "فشل تحديث بيانات المستخدم"})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{"success": true, "message": "تم تحديث بيانات المستخدم بنجاح"})
}
// حذف المستخدم (Soft Delete)
func (h *UserHandler) DeleteUser(w http.ResponseWriter, r *http.Request) {
	parts := strings.Split(r.URL.Path, "/")
	idStr := parts[len(parts)-1]
	id, err := strconv.Atoi(idStr)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "معرف غير صالح"})
		return
	}

	_, err = h.DB.Exec("UPDATE Users SET is_deleted = 1 WHERE id = @p1", id)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]interface{}{"success": false, "message": "فشل حذف المستخدم"})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"message": "تم حذف المستخدم بنجاح"})
}
