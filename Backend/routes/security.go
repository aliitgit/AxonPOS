package routes

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"casher/handlers"
	"casher/services"
)

// The key is the matched ServeMux pattern, never a client-supplied URL prefix.
// Alternatives refer to existing grants, including the historical EDITE_ITEMS spelling.
var policy = map[string]map[string]string{
	"/api/me/password":                  {"PUT": "session"},
	"/api/me":                           {"GET": "session"},
	"/api/logout":                       {"POST": "session"},
	"/api/users":                        {"GET": "VIEW_USERS", "POST": "ADD_USERS CREATE_USERS"},
	"/api/users/":                       {"PUT": "EDIT_USERS", "DELETE": "DELETE_USERS"},
	"/api/permissions":                  {"GET": "MANAGE_USER_PERMISSIONS"},
	"/api/user-permissions":             {"GET": "MANAGE_USER_PERMISSIONS", "PUT": "MANAGE_USER_PERMISSIONS", "POST": "MANAGE_USER_PERMISSIONS"},
	"/api/user-warehouses":              {"GET": "MANAGE_USER_PERMISSIONS", "PUT": "MANAGE_USER_PERMISSIONS", "POST": "MANAGE_USER_PERMISSIONS"},
	"/api/categories":                   crud("MANAGE_CATEGORIES ADD_ITEMS EDITE_ITEMS EDIT_ITEMS VIEW_ITEMS VIEW_POS CREATE_SALE STOCK_COUNT", "MANAGE_CATEGORIES"),
	"/api/units":                        crud("MANAGE_CATEGORIES MANAGE_UNITS ADD_ITEMS EDITE_ITEMS EDIT_ITEMS VIEW_ITEMS VIEW_POS CREATE_SALE STOCK_COUNT", "MANAGE_CATEGORIES MANAGE_UNITS"),
	"/api/suppliers":                    crud("VIEW_SUPPLIERS MANAGE_SUPPLIERS STOCK_COUNT ADD_ITEMS EDITE_ITEMS EDIT_ITEMS", "MANAGE_SUPPLIERS"),
	"/api/warehouses":                   crud("VIEW_WAREHOUSES MANAGE_WAREHOUSES VIEW_CASHBOX STOCK_COUNT ADD_ITEMS EDITE_ITEMS EDIT_ITEMS VIEW_ITEMS VIEW_POS CREATE_SALE VIEW_SALES_LIST EDIT_SALE VIEW_REPORTS VIEW_PROFIT_REPORT", "MANAGE_WAREHOUSES"),
	"/api/items":                        {"GET": "VIEW_ITEMS ADD_ITEMS EDITE_ITEMS EDIT_ITEMS DELETE_ITEMS VIEW_POS CREATE_SALE EDIT_SALE STOCK_COUNT", "POST": "ADD_ITEMS", "PUT": "EDITE_ITEMS EDIT_ITEMS", "DELETE": "DELETE_ITEMS"},
	"/api/items/barcode":                {"GET": "VIEW_ITEMS VIEW_POS CREATE_SALE ADD_ITEMS EDITE_ITEMS EDIT_ITEMS EDIT_SALE STOCK_COUNT"},
	"/api/customers":                    {"GET": "VIEW_CUSTOMERS MANAGE_CUSTOMERS CREATE_VOUCHER VIEW_VOUCHERS EDIT_VOUCHER VIEW_REPORTS CREATE_SALE VIEW_POS EDIT_SALE VIEW_SALES_LIST", "POST": "ADD_CUSTOMERS MANAGE_CUSTOMERS", "PUT": "EDIT_CUSTOMERS MANAGE_CUSTOMERS", "DELETE": "DELETE_CUSTOMERS MANAGE_CUSTOMERS"},
	"/api/customers/":                   {"PUT": "EDIT_CUSTOMER_BALANCE MANAGE_CUSTOMERS", "GET": "VIEW_REPORTS"},
	"/api/customers/balance":            {"GET": "VIEW_REPORTS VIEW_POS CREATE_SALE CREATE_VOUCHER EDIT_SALE MANAGE_CUSTOMERS"},
	"/api/sales":                        {"GET": "VIEW_POS VIEW_SALES_LIST", "POST": "CREATE_SALE"},
	"/api/sales/":                       {"GET": "VIEW_POS VIEW_SALES_LIST EDIT_SALE", "PUT": "EDIT_SALE", "DELETE": "DELETE_SALE"},
	"/api/sales/lists":                  {"POST": "CREATE_SALE", "PUT": "EDIT_SALE", "DELETE": "DELETE_SALE"},
	"/api/sales/lists/":                 {"PUT": "EDIT_SALE", "DELETE": "DELETE_SALE"},
	"/api/sales/lists/manage":           {"GET": "VIEW_SALES_LIST EDIT_SALE", "PUT": "EDIT_SALE", "DELETE": "DELETE_SALE"},
	"/api/sales/previous-order":         {"GET": "CREATE_SALE VIEW_SALES_LIST"},
	"/api/sales/history":                {"GET": "VIEW_SALES_LIST"},
	"/api/receipt-vouchers":             {"GET": "VIEW_VOUCHERS CREATE_VOUCHER VIEW_REPORTS", "POST": "CREATE_VOUCHER"},
	"/api/receipt-vouchers/":            {"PUT": "EDIT_VOUCHER", "PATCH": "EDIT_VOUCHER", "DELETE": "DELETE_VOUCHER CANCEL_VOUCHER"},
	"/api/warehouse/stock-count":        {"GET": "STOCK_COUNT"},
	"/api/warehouse/stock-count/toggle": {"POST": "STOCK_COUNT"},
	"/api/warehouse/stock-count/reset":  {"POST": "STOCK_COUNT"},
	"/api/reports/profit":               {"GET": "VIEW_PROFIT_REPORT"},
	"/api/reports/sales":                {"GET": "VIEW_REPORTS"},
	"/api/reports/debts":                {"GET": "VIEW_REPORTS"},
	"/api/reports/cashbox":              {"GET": "VIEW_CASHBOX"},
	"/api/settings":                     {"GET": "session", "PUT": "MANAGE_SETTINGS"},
	"/api/settings/setup":               {"PUT": "MANAGE_SETTINGS"},
	"/api/settings/appearance":          {"PUT": "MANAGE_SETTINGS"},
	"/api/settings/pick-folder":         {"GET": "MANAGE_SETTINGS"},
	"/api/settings/backup-now":          {"POST": "MANAGE_SETTINGS BACKUP_DATABASE"},
}

func crud(read, write string) map[string]string {
	return map[string]string{"GET": read, "POST": write, "PUT": write, "DELETE": write}
}

func allowed(c *services.Claims, path, method string) bool {
	rule, ok := policy[path][method]
	if !ok || c == nil || c.UserID <= 0 {
		return false
	}
	if c.RoleID == 1 || rule == "session" {
		return true
	}
	for _, code := range strings.Fields(rule) {
		if slices.Contains(c.Permissions, code) {
			return true
		}
	}
	return false
}

func reject(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "message": msg})
}

type requestInfo struct{ user int }
type infoKey struct{}

func guard(db *sql.DB, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		raw, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || raw == "" {
			reject(w, 401, "يرجى تسجيل الدخول أولاً")
			return
		}
		c, err := services.Session(r.Context(), db, raw)
		if errors.Is(err, services.ErrInvalidToken) {
			reject(w, 401, services.ErrInvalidToken.Error())
			return
		}
		if err != nil {
			reject(w, 503, "تعذر التحقق من الجلسة")
			return
		}
		if info, ok := r.Context().Value(infoKey{}).(*requestInfo); ok {
			info.user = c.UserID
		}
		path := strings.TrimPrefix(r.Pattern, "GET ")
		if !allowed(c, path, r.Method) {
			reject(w, 403, "لا تملك صلاحية تنفيذ هذه العملية")
			return
		}
		if r.Method == "GET" && (strings.HasPrefix(path, "/api/reports/") || path == "/api/receipt-vouchers" || path == "/api/customers/") {
			q := r.URL.Query()
			from, to := q.Get("from"), q.Get("to")
			for _, value := range []string{from, to} {
				if value != "" {
					if d, e := time.Parse("2006-01-02", value); e != nil || d.Year() < 1 {
						reject(w, 400, "تاريخ الفترة غير صالح")
						return
					}
				}
			}
			if from != "" && to != "" && from > to {
				reject(w, 400, "تاريخ البداية بعد نهاية الفترة")
				return
			}
		}
		ctx := context.WithValue(r.Context(), claimsKey, c)
		ctx = context.WithValue(ctx, "user_id", c.UserID)
		ctx = context.WithValue(ctx, "role_id", c.RoleID)
		ctx = context.WithValue(ctx, "permissions", c.Permissions)
		ctx = context.WithValue(ctx, "warehouse_ids", c.WarehouseIDs)
		next(w, r.WithContext(ctx))
	}
}

// Only loopback clients reach this server. Ignore forwarded addresses. Bound both
// per-account and aggregate attempts, including the memory used by unknown names.
type attempts struct {
	start time.Time
	n     int
}
type limiter struct {
	sync.Mutex
	global attempts
	names  map[string]attempts
}

func (l *limiter) allow(user string, now time.Time) bool {
	l.Lock()
	defer l.Unlock()
	if now.Sub(l.global.start) >= time.Minute {
		l.global = attempts{start: now}
		l.names = make(map[string]attempts)
	}
	if l.global.n >= 60 {
		return false
	}
	l.global.n++
	user = strings.ToLower(strings.TrimSpace(user))
	a := l.names[user]
	a.n++
	l.names[user] = a
	return a.n <= 8
}

type safeResponse struct {
	http.ResponseWriter
	status int
}

func (w *safeResponse) WriteHeader(n int) {
	if w.status != 0 {
		return
	}
	w.status = n
	if n >= 500 {
		w.Header().Del("Content-Length")
		reject(w.ResponseWriter, n, "تعذر إكمال العملية. رقم الطلب "+w.Header().Get("X-Request-ID"))
		return
	}
	w.ResponseWriter.WriteHeader(n)
}
func (w *safeResponse) Write(b []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(200)
	}
	if w.status >= 500 {
		return len(b), nil
	}
	return w.ResponseWriter.Write(b)
}

func secure(mux *http.ServeMux) http.Handler {
	var limits limiter
	slots := make(chan struct{}, 48)
	return http.HandlerFunc(func(out http.ResponseWriter, r *http.Request) {
		w := &safeResponse{ResponseWriter: out}
		id := make([]byte, 12)
		rand.Read(id)
		requestID := hex.EncodeToString(id)
		w.Header().Set("X-Request-ID", requestID)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		info := new(requestInfo)
		ctx, cancel := context.WithTimeout(context.WithValue(r.Context(), infoKey{}, info), requestTimeout(r.URL.Path))
		defer cancel()
		r = r.WithContext(ctx)
		_, pattern := mux.Handler(r)
		defer func() {
			if recover() != nil {
				w.WriteHeader(500)
			}
			if w.status >= 400 || r.Method != "GET" || pattern == "/api/settings/pick-folder" {
				log.Printf("security request=%s user=%d method=%.10q route=%q status=%d", requestID, info.user, r.Method, pattern, w.status)
			}
		}()
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			reject(w, 429, "الخدمة مشغولة")
			return
		}
		if len(r.URL.RequestURI()) > 8192 {
			reject(w, 414, "الطلب طويل جداً")
			return
		}
		for _, name := range []string{"cursor", "limit", "offset", "page", "page_size", "pageSize"} {
			if val := r.URL.Query().Get(name); val != "" {
				v, e := strconv.Atoi(val)
				if e != nil || v < 0 || v > 2147483647 || (name != "cursor" && v > 1000000) || (name != "cursor" && name != "offset" && name != "page" && v > 1000) {
					reject(w, 400, "حجم الصفحة غير صالح")
					return
				}
			}
		}
		if r.Method == "POST" || r.Method == "PUT" || r.Method == "PATCH" || r.Method == "DELETE" {
			size := int64(2 << 20)
			if pattern == "/api/settings" {
				size = 5 << 20
			}
			if pattern == "POST /api/login" {
				size = 4096
			}
			b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, size))
			if err != nil {
				reject(w, 413, "حجم الطلب غير مسموح")
				return
			}
			if len(b) > 0 {
				mt, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
				if mt != "application/json" {
					reject(w, 415, "يلزم إرسال JSON")
					return
				}
				if !json.Valid(b) || bytes.TrimSpace(b)[0] != '{' {
					reject(w, 400, "طلب غير صالح")
					return
				}
			}
			r.Body = io.NopCloser(bytes.NewReader(b))
			if pattern == "POST /api/login" {
				var login services.LoginRequest
				_ = json.Unmarshal(b, &login)
				if !limits.allow(login.Username, time.Now()) {
					w.Header().Set("Retry-After", "60")
					reject(w, 429, "محاولات كثيرة. أعد المحاولة بعد دقيقة")
					return
				}
			}
			fp := sha256.New()
			fp.Write([]byte(r.Method + " " + r.URL.RequestURI() + "\n"))
			fp.Write(b)
			r = handlers.WithFingerprint(r, fp.Sum(nil))
		}
		mux.ServeHTTP(w, r)
	})
}
func requestTimeout(path string) time.Duration {
	if path == "/api/settings/setup" || path == "/api/settings/backup-now" || path == "/api/settings/pick-folder" {
		return 15 * time.Minute
	}
	return 60 * time.Second
}

// An opaque file origin alone is not a trusted desktop identity.
func LocalOnly(next http.Handler, managed bool, nonce string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, _ := net.SplitHostPort(r.Host)
		if host == "" {
			host = r.Host
		}
		origin := r.Header.Get("Origin")
		trusted := origin == "" || origin == "http://localhost:3000" || origin == "http://127.0.0.1:3000"
		if managed {
			trusted = (origin == "" || origin == "null") && ((r.Method == "OPTIONS" && origin == "null") ||
				len(nonce) >= 32 && r.Header.Get("X-Axon-Client") == nonce)
		}
		if (host != "127.0.0.1" && host != "localhost") || !trusted {
			reject(w, 403, "مصدر الطلب غير مسموح")
			return
		}
		next.ServeHTTP(w, r)
	})
}
