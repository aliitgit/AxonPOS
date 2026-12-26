package services

import (
	"casher/config"
	"casher/models"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
	"log"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

var ErrInvalidCredentials = errors.New("اسم المستخدم أو كلمة المرور غير صحيحة")
var ErrInvalidToken = errors.New("الجلسة غير صالحة أو منتهية، يرجى تسجيل الدخول مجدداً")

const tokenTTL = 12 * time.Hour
const issuer = "axon-pos-local-v2"

var signingKey []byte
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("timing-only"), bcrypt.DefaultCost)

func InitializeAuth() error {
	k, err := config.SigningKey()
	if err != nil {
		return err
	}
	signingKey = k
	return nil
}

type LoginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}
type LoginResponse struct {
	Token string
	User  models.User
}
type Claims struct {
	UserID       int      `json:"uid"`
	Username     string   `json:"-"`
	RoleID       int      `json:"-"`
	RoleName     string   `json:"-"`
	Permissions  []string `json:"-"`
	WarehouseIDs []int    `json:"-"`
	jwt.RegisteredClaims
}

func HashNewPassword(password string) (string, error) {
	if utf8.RuneCountInString(strings.TrimSpace(password)) < 12 || len(password) > 72 {
		return "", errors.New("استخدم كلمة مرور من 12 حرفاً على الأقل وبحد أقصى 72 بايت")
	}
	b, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	return string(b), err
}

func issue(ctx context.Context, db *sql.DB, uid int, hash string) (string, error) {
	if len(signingKey) != 32 {
		return "", errors.New("signing key unavailable")
	}
	var id [32]byte
	if _, err := rand.Read(id[:]); err != nil {
		return "", err
	}
	now := time.Now()
	claims := Claims{UserID: uid, RegisteredClaims: jwt.RegisteredClaims{
		ID: hex.EncodeToString(id[:]), Issuer: issuer, Audience: jwt.ClaimStrings{issuer}, Subject: strconv.Itoa(uid),
		IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(tokenTTL))}}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(signingKey)
	if err != nil {
		return "", err
	}
	res, err := db.ExecContext(ctx, `INSERT dbo.AxonSessions(session_id,user_id,expires_at)
 SELECT @p1,id,DATEADD(hour,12,SYSUTCDATETIME()) FROM dbo.Users WITH (UPDLOCK)
 WHERE id=@p2 AND is_active=1 AND is_deleted=0 AND password_hash COLLATE Latin1_General_100_BIN2=@p3`, claims.ID, uid, hash)
	if err != nil {
		return "", err
	}
	if n, err := res.RowsAffected(); err != nil || n != 1 {
		return "", ErrInvalidCredentials
	}
	_, _ = db.ExecContext(ctx, "DELETE TOP(100) FROM dbo.AxonSessions WHERE expires_at<=SYSUTCDATETIME()")
	return token, nil
}

func ParseToken(raw string) (*Claims, error) {
	if len(signingKey) != 32 || len(raw) > 2048 {
		return nil, ErrInvalidToken
	}
	c := new(Claims)
	t, err := jwt.ParseWithClaims(raw, c, func(*jwt.Token) (any, error) { return signingKey, nil },
		jwt.WithValidMethods([]string{"HS256"}), jwt.WithExpirationRequired(), jwt.WithIssuedAt(), jwt.WithIssuer(issuer), jwt.WithAudience(issuer))
	if err != nil || !t.Valid || c.IssuedAt == nil || c.ExpiresAt == nil || c.ExpiresAt.Sub(c.IssuedAt.Time) > tokenTTL || len(c.ID) != 64 || c.UserID <= 0 || c.Subject != strconv.Itoa(c.UserID) {
		return nil, ErrInvalidToken
	}
	if _, err = hex.DecodeString(c.ID); err != nil {
		return nil, ErrInvalidToken
	}
	return c, nil
}

func Session(ctx context.Context, db *sql.DB, raw string) (*Claims, error) {
	c, err := ParseToken(raw)
	if err != nil {
		return nil, err
	}
	err = db.QueryRowContext(ctx, `SELECT u.username,u.role_id,r.name FROM dbo.Users u
 JOIN dbo.Roles r ON r.id=u.role_id JOIN dbo.AxonSessions s ON u.id=s.user_id
 WHERE u.id=@p1 AND s.session_id=@p2 AND s.expires_at>SYSUTCDATETIME() AND u.is_deleted=0 AND u.is_active=1`, c.UserID, c.ID).Scan(&c.Username, &c.RoleID, &c.RoleName)
	if err == sql.ErrNoRows {
		return nil, ErrInvalidToken
	}
	if err != nil {
		return nil, err
	}
	c.Permissions, err = fetchUserPermissions(ctx, db, c.UserID, c.RoleID)
	if err != nil {
		return nil, err
	}
	c.WarehouseIDs, err = fetchUserWarehouses(ctx, db, c.UserID, c.RoleID)
	if err != nil {
		return nil, err
	}
	return c, nil
}

func AuthenticateUser(ctx context.Context, db *sql.DB, req LoginRequest) (*LoginResponse, error) {
	var u models.User
	var hash string
	err := db.QueryRowContext(ctx, `SELECT u.id,u.username,u.full_name,u.password_hash,u.role_id,r.name,u.is_active,u.image,u.created_at
 FROM dbo.Users u JOIN dbo.Roles r ON r.id=u.role_id WHERE u.username=@p1 AND u.is_deleted=0`, strings.TrimSpace(req.Username)).Scan(&u.ID, &u.Username, &u.FullName, &hash, &u.RoleID, &u.RoleName, &u.IsActive, &u.Image, &u.CreatedAt)
	if err != nil && err != sql.ErrNoRows {
		return nil, err
	}
	if err == sql.ErrNoRows {
		hash = string(dummyHash)
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(req.Password)) != nil || !u.IsActive || u.ID <= 0 {
		return nil, ErrInvalidCredentials
	}
	if cost, err := bcrypt.Cost([]byte(hash)); err == nil && cost < bcrypt.DefaultCost {
		upgraded, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
		if err != nil {
			return nil, err
		}
		if _, err = db.ExecContext(ctx, "UPDATE dbo.Users SET password_hash=@p1 WHERE id=@p2 AND password_hash COLLATE Latin1_General_100_BIN2=@p3", string(upgraded), u.ID, hash); err != nil {
			return nil, err
		}
		hash = string(upgraded)
	}
	u.Permissions, err = fetchUserPermissions(ctx, db, u.ID, u.RoleID)
	if err != nil {
		return nil, err
	}
	token, err := issue(ctx, db, u.ID, hash)
	if err != nil {
		return nil, err
	}
	go logUserAudit(db, u.ID, "LOGIN", "Users", u.ID, "تم تسجيل الدخول بنجاح")
	return &LoginResponse{Token: token, User: u}, nil
}

// The interactive CLI and the managed first-run flow share the same guard.
// Never revive an archived administrator or infer admin from a vacant ID.
func InsertFirstAdmin(ctx context.Context, tx *sql.Tx, name, fullName, pass string) error {
	name, fullName = strings.TrimSpace(name), strings.TrimSpace(fullName)
	if name == "" || fullName == "" || utf8.RuneCountInString(name) > 50 || utf8.RuneCountInString(fullName) > 100 {
		return errors.New("invalid administrator name")
	}
	hash, err := HashNewPassword(pass)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `IF ISNULL(IS_MEMBER('db_owner'),0)<>1 THROW 51010,'owner required',1;
 DECLARE @role int=(SELECT id FROM dbo.Roles WHERE name=N'admin');
 IF ISNULL(@role,0)<>1 THROW 51012,'invalid admin role',1;
 INSERT INTO dbo.Users(username,full_name,password_hash,role_id,is_active,is_deleted,default_password,created_at)
 SELECT @p1,@p2,@p3,@role,1,0,0,GETDATE() WHERE NOT EXISTS
 (SELECT 1 FROM dbo.Users WITH (UPDLOCK,HOLDLOCK) WHERE role_id=@role);
 IF @@ROWCOUNT<>1 THROW 51011,'admin already exists',1;`, name, fullName, hash)
	return err
}

func BootstrapAdmin(ctx context.Context, db *sql.DB, name, pass string) error {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelSerializable})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = InsertFirstAdmin(ctx, tx, name, name, pass); err != nil {
		return err
	}
	return tx.Commit()
}

func fetchUserPermissions(ctx context.Context, db *sql.DB, userID int, roleID int) ([]string, error) {
	var query string
	var rows *sql.Rows
	var err error

	// إذا كان مدير النظام (RoleID == 1)، امنحه كل الصلاحيات تلقائياً
	if roleID == 1 {
		query = `SELECT code FROM Permissions`
		rows, err = db.QueryContext(ctx, query)
	} else {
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

func logUserAudit(db *sql.DB, userID int, action string, tableName string, recordID int, details string) {
	query := `
		INSERT INTO AuditLogs (user_id, action, table_name, record_id, details, created_at)
		VALUES (@p1, @p2, @p3, @p4, @p5, @p6)
	`
	_, err := db.Exec(query, userID, action, tableName, recordID, details, time.Now())
	if err != nil {
		log.Printf("audit log failed user=%d", userID)
	}
}

func fetchUserWarehouses(ctx context.Context, db *sql.DB, userID int, roleID int) ([]int, error) {
	var rows *sql.Rows
	var err error

	// إذا كان مدير النظام (RoleID == 1)، يمكنه الوصول لكل المخازن أو نتركها فارغة لتدل على الكل
	if roleID == 1 {
		rows, err = db.QueryContext(ctx, "SELECT id FROM Warehouses WHERE is_deleted = 0 AND is_active = 1")
	} else {
		rows, err = db.QueryContext(ctx, "SELECT uw.warehouse_id FROM UserWarehouses uw JOIN Warehouses w ON w.id=uw.warehouse_id WHERE uw.user_id=@p1 AND w.is_active=1 AND w.is_deleted=0", userID)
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
	return warehouses, rows.Err()
}
