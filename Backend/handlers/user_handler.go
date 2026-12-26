package handlers

import (
	"database/sql"
	"encoding/json"
	"golang.org/x/crypto/bcrypt"
	"net/http"
	"strconv"
	"strings"

	"casher/models"

	"casher/services"
	"slices"
)

type UserHandler struct {
	DB *sql.DB
}

func NewUserHandler(db *sql.DB) *UserHandler {
	return &UserHandler{DB: db}
}

// جلب جميع المستخدمين غير المحذوفين
func (h *UserHandler) GetUsers(w http.ResponseWriter, r *http.Request) {
	rows, err := h.DB.QueryContext(r.Context(), `
		SELECT id, username, full_name, role_id, is_active, created_at
		FROM Users WHERE is_deleted = 0
	`)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer rows.Close()

	var users []models.User
	for rows.Next() {
		var u models.User
		if err := rows.Scan(&u.ID, &u.Username, &u.FullName, &u.RoleID, &u.IsActive, &u.CreatedAt); err != nil {
			w.WriteHeader(500)
			return
		}
		users = append(users, u)
	}

	if rows.Err() != nil {
		w.WriteHeader(500)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(users)
}

type accountInput struct {
	Username    string   `json:"username"`
	FullName    string   `json:"full_name"`
	Password    string   `json:"password"`
	RoleID      int      `json:"role_id"`
	Active      bool     `json:"is_active"`
	Permissions []string `json:"permissions"`
}

func admin(r *http.Request) bool { return r.Context().Value("role_id") == 1 }
func grant(r *http.Request, code string) bool {
	perms, _ := r.Context().Value("permissions").([]string)
	return admin(r) || slices.Contains(perms, code)
}
func decodeAccount(w http.ResponseWriter, r *http.Request, creating bool) (accountInput, bool) {
	var a accountInput
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if dec.Decode(&a) != nil || strings.TrimSpace(a.Username) == "" || strings.TrimSpace(a.FullName) == "" || a.RoleID <= 0 || len(a.Permissions) > 512 {
		saleJSONError(w, 400, "بيانات المستخدم غير صالحة")
		return a, false
	}
	if !fits(strings.TrimSpace(a.Username), 50) || !fits(strings.TrimSpace(a.FullName), 100) {
		saleJSONError(w, 400, "اسم المستخدم أو الاسم الكامل أطول من المسموح")
		return a, false
	}
	a.Username = strings.TrimSpace(a.Username)
	a.FullName = strings.TrimSpace(a.FullName)
	if creating && !admin(r) && (a.RoleID != 2 || len(a.Permissions) > 0) || !creating && (!admin(r) && a.Password != "" || len(a.Permissions) > 0) {
		saleJSONError(w, 403, "تغيير الدور أو كلمة المرور يتطلب صلاحية المدير")
		return a, false
	}
	if creating || a.Password != "" {
		hash, err := services.HashNewPassword(a.Password)
		if err != nil {
			saleJSONError(w, 400, err.Error())
			return a, false
		}
		a.Password = hash
	}
	return a, true
}

// Lock the target through the update. Delegates cannot edit themselves, another
// administrator, or a user with permissions/scopes outside their own grant.
func lockTarget(w http.ResponseWriter, r *http.Request, tx *sql.Tx, id int, allowSelf bool) (int, bool) {
	var role int
	err := tx.QueryRowContext(r.Context(), "SELECT role_id FROM dbo.Users WITH(UPDLOCK,HOLDLOCK) WHERE id=@p1 AND is_deleted=0", id).Scan(&role)
	if err != nil {
		if err == sql.ErrNoRows {
			saleJSONError(w, 404, "المستخدم غير موجود")
		} else {
			w.WriteHeader(500)
		}
		return 0, false
	}
	actor := r.Context().Value("user_id").(int)
	denied := actor == id && (!allowSelf || !admin(r))
	if !admin(r) {
		var outside int
		err = tx.QueryRowContext(r.Context(), `SELECT CASE WHEN EXISTS(
    SELECT permission_id FROM UserPermissions WHERE user_id=@p1 EXCEPT SELECT permission_id FROM UserPermissions WHERE user_id=@p2)
    OR EXISTS(SELECT warehouse_id FROM UserWarehouses WHERE user_id=@p1 EXCEPT SELECT warehouse_id FROM UserWarehouses WHERE user_id=@p2)
    THEN 1 ELSE 0 END`, id, actor).Scan(&outside)
		if err != nil {
			w.WriteHeader(500)
			return 0, false
		}
		denied = denied || role == 1 || outside != 0
	}
	if denied {
		saleJSONError(w, 403, "لا يمكن تعديل هذا الحساب")
		return 0, false
	}
	return role, true
}

// Serialize the final check, including when two administrators concurrently
// attempt to remove or demote one another. The caller rolls back on rejection.
func ensureAdministrator(w http.ResponseWriter, tx *sql.Tx) bool {
	var id int
	err := tx.QueryRow("SELECT TOP (1) id FROM dbo.Users WITH(UPDLOCK,HOLDLOCK) WHERE role_id=1 AND is_active=1 AND is_deleted=0 ORDER BY id").Scan(&id)
	if err == sql.ErrNoRows {
		saleJSONError(w, 409, "يجب إبقاء مدير واحد فعال على الأقل")
		return false
	}
	if err != nil {
		w.WriteHeader(500)
		return false
	}
	return true
}

func finishAccount(w http.ResponseWriter, tx *sql.Tx, id int, msg string) {
	if _, err := tx.Exec("DELETE FROM dbo.AxonSessions WHERE user_id=@p1", id); err != nil {
		w.WriteHeader(500)
		return
	}
	if tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	writeAuthJSON(w, 200, map[string]any{"success": true, "message": msg})
}

func (h *UserHandler) CreateUser(w http.ResponseWriter, r *http.Request) {
	a, ok := decodeAccount(w, r, true)
	if !ok {
		return
	}
	tx, err := h.DB.BeginTx(r.Context(), nil)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	var id int
	err = tx.QueryRow(`INSERT INTO dbo.Users(username,full_name,password_hash,role_id,is_active,is_deleted,default_password,created_at)
 OUTPUT INSERTED.id VALUES(@p1,@p2,@p3,@p4,@p5,0,0,GETDATE())`, a.Username, a.FullName, a.Password, a.RoleID, a.Active).Scan(&id)
	if err != nil {
		handleDBError(w, err)
		return
	}
	if !savePermissions(w, r, tx, id, a.RoleID, a.Permissions) {
		return
	}
	if tx.Commit() != nil {
		w.WriteHeader(500)
		return
	}
	writeAuthJSON(w, 201, map[string]any{"success": true, "message": "تم إضافة المستخدم بنجاح"})
}

func (h *UserHandler) UpdateUser(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(strings.TrimPrefix(r.URL.Path, "/api/users/"))
	if err != nil || id <= 0 {
		saleJSONError(w, 400, "معرف غير صالح")
		return
	}
	a, ok := decodeAccount(w, r, false)
	if !ok {
		return
	}
	tx, err := h.DB.BeginTx(r.Context(), nil)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	role, ok := lockTarget(w, r, tx, id, true)
	if !ok {
		return
	}
	if r.Context().Value("user_id") == id && a.Password != "" {
		saleJSONError(w, 403, "استخدم تغيير كلمة المرور من الشريط العلوي")
		return
	}
	if (role != a.RoleID && !admin(r)) || (r.Context().Value("user_id") == id && (role != a.RoleID || !a.Active)) {
		saleJSONError(w, 403, "لا يمكن تعديل الدور أو تعطيل الحساب")
		return
	}
	_, err = tx.Exec(`UPDATE dbo.Users SET username=@p1,full_name=@p2,role_id=@p3,is_active=@p4,
 password_hash=CASE WHEN @p5='' THEN password_hash ELSE @p5 END WHERE id=@p6`, a.Username, a.FullName, a.RoleID, a.Active, a.Password, id)
	if err != nil {
		handleDBError(w, err)
		return
	}
	if role == 1 && (!a.Active || a.RoleID != 1) && !ensureAdministrator(w, tx) {
		return
	}
	if role == 1 && a.RoleID != 1 && !savePermissions(w, r, tx, id, a.RoleID, nil) {
		return
	}
	finishAccount(w, tx, id, "تم تحديث بيانات المستخدم بنجاح")
}

func (h *UserHandler) DeleteUser(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(strings.TrimPrefix(r.URL.Path, "/api/users/"))
	if err != nil || id <= 0 {
		saleJSONError(w, 400, "معرف غير صالح")
		return
	}
	tx, err := h.DB.BeginTx(r.Context(), nil)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	role, ok := lockTarget(w, r, tx, id, false)
	if !ok {
		return
	}
	if _, err = tx.Exec("UPDATE Users SET is_deleted=1 WHERE id=@p1", id); err != nil {
		w.WriteHeader(500)
		return
	}
	if role == 1 && !ensureAdministrator(w, tx) {
		return
	}
	finishAccount(w, tx, id, "تم حذف المستخدم بنجاح")
}

func (h *UserHandler) ChangeOwnPassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Current string `json:"current_password"`
		New     string `json:"new_password"`
	}
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if d.Decode(&body) != nil || body.Current == "" || len(body.Current) > 72 || body.New == body.Current {
		saleJSONError(w, 400, "أدخل كلمة المرور الحالية وكلمة جديدة مختلفة")
		return
	}
	id := r.Context().Value("user_id").(int)
	var old string
	err := h.DB.QueryRowContext(r.Context(), "SELECT password_hash FROM dbo.Users WHERE id=@p1 AND is_active=1 AND is_deleted=0", id).Scan(&old)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(old), []byte(body.Current)) != nil {
		saleJSONError(w, 403, "كلمة المرور الحالية غير صحيحة")
		return
	}
	hash, err := services.HashNewPassword(body.New)
	if err != nil {
		saleJSONError(w, 400, err.Error())
		return
	}
	tx, err := h.DB.BeginTx(r.Context(), nil)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(r.Context(), `UPDATE dbo.Users SET password_hash=@p1,default_password=0 WHERE id=@p2 AND password_hash COLLATE Latin1_General_100_BIN2=@p3 AND is_active=1 AND is_deleted=0`, hash, id, old)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	if n, e := result.RowsAffected(); e != nil || n != 1 {
		saleJSONError(w, 409, "تم تغيير بيانات الحساب. أعد تسجيل الدخول")
		return
	}
	if _, err = tx.ExecContext(r.Context(), "INSERT dbo.AuditLogs(user_id,action,table_name,record_id,details,created_at) VALUES(@p1,'PASSWORD_CHANGE','Users',@p1,N'تغيير كلمة المرور الشخصية',GETDATE())", id); err != nil {
		w.WriteHeader(500)
		return
	}
	finishAccount(w, tx, id, "تم تغيير كلمة المرور. أعد تسجيل الدخول")
}
