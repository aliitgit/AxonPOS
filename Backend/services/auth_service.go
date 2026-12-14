package services

import (
	"database/sql"
	"errors"
	"log"
	"os"
	"time"

	"casher/config"
	"casher/models"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
)

// أخطاء المصادقة المعروفة
var (
	ErrInvalidCredentials = errors.New("اسم المستخدم أو كلمة المرور غير صحيحة")
	ErrAccountDisabled    = errors.New("هذا الحساب معطل، يرجى مراجعة مدير النظام")
	ErrInvalidToken       = errors.New("الجلسة غير صالحة أو منتهية، يرجى تسجيل الدخول مجدداً")
)

const tokenTTL = 12 * time.Hour

var jwtSecret = loadJWTSecret()

func loadJWTSecret() []byte {
	secret := os.Getenv("JWT_SECRET")
	if secret == "" {
		log.Println("⚠️  JWT_SECRET غير مضبوط — يستخدم مفتاح تطوير مؤقت، لا تستخدمه في الإنتاج")
		secret = "dev-only-change-me"
	}
	return []byte(secret)
}

type LoginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type LoginResponse struct {
	Token string      `json:"token"`
	User  models.User `json:"user"`
}

// Claims البيانات المخزنة داخل توكن JWT (تمت إضافة Permissions هنا)
type Claims struct {
	UserID       int      `json:"uid"`
	Username     string   `json:"username"`
	RoleID       int      `json:"role_id"`
	RoleName     string   `json:"role_name"`
	Permissions  []string `json:"permissions"`
	WarehouseIDs []int    `json:"warehouse_ids"` // 👈 تخزين مخازن المستخدم المسموحة في التوكن
	jwt.RegisteredClaims
}

// دالة مساعدة لجلب صلاحيات المستخدم من قاعدة البيانات أثناء تسجيل الدخول
func fetchUserPermissions(db *sql.DB, userID int, roleID int) ([]string, error) {
	var query string
	var rows *sql.Rows
	var err error

	// إذا كان مدير النظام (RoleID == 1)، امنحه كل الصلاحيات تلقائياً
	if roleID == 1 {
		query = `SELECT code FROM Permissions`
		rows, err = db.Query(query)
	} else {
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

// GenerateToken يُنشئ توكن JWT موقّعاً ويضمن تضمين الصلاحيات بداخله
func GenerateToken(user *models.User, warehouseIDs []int) (string, error) {
	now := time.Now()
	claims := Claims{
		UserID:       user.ID,
		Username:     user.Username,
		RoleID:       user.RoleID,
		RoleName:     user.RoleName,
		Permissions:  user.Permissions,
		WarehouseIDs: warehouseIDs,
		RegisteredClaims: jwt.RegisteredClaims{
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(tokenTTL)),
		},
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(jwtSecret)
}

func ParseToken(tokenStr string) (*Claims, error) {
	token, err := jwt.ParseWithClaims(tokenStr, &Claims{}, func(t *jwt.Token) (interface{}, error) {
		return jwtSecret, nil
	}, jwt.WithValidMethods([]string{"HS256"}))
	if err != nil || !token.Valid {
		return nil, ErrInvalidToken
	}
	claims, ok := token.Claims.(*Claims)
	if !ok {
		return nil, ErrInvalidToken
	}
	return claims, nil
}

func AuthenticateUser(req LoginRequest) (*LoginResponse, error) {
	db := config.DB

	query := `
		SELECT id, username, full_name, password_hash, role_id, is_active, image, is_deleted, default_password, created_at
		FROM Users
		WHERE username = @p1 AND is_deleted = 0
	`

	row := db.QueryRow(query, req.Username)

	var user models.User
	var passwordHash string

	err := row.Scan(
		&user.ID,
		&user.Username,
		&user.FullName,
		&passwordHash,
		&user.RoleID,
		&user.IsActive,
		&user.Image,
		&user.IsDeleted,
		&user.DefaultPassword,
		&user.CreatedAt,
	)

	if err != nil {
		if err == sql.ErrNoRows {
			return nil, ErrInvalidCredentials
		}
		return nil, err
	}

	if !user.IsActive {
		return nil, ErrAccountDisabled
	}

	err = bcrypt.CompareHashAndPassword([]byte(passwordHash), []byte(req.Password))
	if err != nil {
		return nil, ErrInvalidCredentials
	}

	// جلب اسم الدور (Role Name)
	var roleName string
	err = db.QueryRow("SELECT name FROM Roles WHERE id = @p1", user.RoleID).Scan(&roleName)
	if err == nil {
		user.RoleName = roleName
	}

	// 👈 جلب صلاحيات المستخدم وإضافتها لكائن المستخدم والتوكن
// 👈 جلب صلاحيات المستخدم
	permissions, err := fetchUserPermissions(db, user.ID, user.RoleID)
	if err == nil {
		user.Permissions = permissions
	} else {
		user.Permissions = []string{}
	}

	// 👈 🔥 جلب المخازن المسموحة للمستخدم وإضافتها للكائن
	warehouseIDs, err := fetchUserWarehouses(db, user.ID, user.RoleID)
	if err != nil {
		warehouseIDs = []int{}
	}

	token, err := GenerateToken(&user, warehouseIDs)
	if err != nil {
		return nil, err
	}

	go logUserAudit(user.ID, "LOGIN", "Users", user.ID, "تم تسجيل الدخول بنجاح")

	return &LoginResponse{Token: token, User: user}, nil
}

func logUserAudit(userID int, action string, tableName string, recordID int, details string) {
	query := `
		INSERT INTO AuditLogs (user_id, action, table_name, record_id, details, created_at)
		VALUES (@p1, @p2, @p3, @p4, @p5, @p6)
	`
	_, err := config.DB.Exec(query, userID, action, tableName, recordID, details, time.Now())
	if err != nil {
		log.Printf("audit log failed (user %d): %v", userID, err)
	}
}

func fetchUserWarehouses(db *sql.DB, userID int, roleID int) ([]int, error) {
	var rows *sql.Rows
	var err error

	// إذا كان مدير النظام (RoleID == 1)، يمكنه الوصول لكل المخازن أو نتركها فارغة لتدل على الكل
	if roleID == 1 {
		rows, err = db.Query("SELECT id FROM Warehouses WHERE is_deleted = 0 AND is_active = 1")
	} else {
		rows, err = db.Query("SELECT warehouse_id FROM UserWarehouses WHERE user_id = @p1", userID)
	}

	if err != nil {
		return nil, err
	}
	defer rows.Close()

	warehouses := []int{}
	for rows.Next() {
		var whID int
		if err := rows.Scan(&whID); err != nil {
			return nil, err
		}
		warehouses = append(warehouses, whID)
	}
	return warehouses, nil
}