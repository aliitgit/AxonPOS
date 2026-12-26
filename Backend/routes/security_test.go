package routes

import (
	"casher/services"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"
)

func TestPolicyCoverage(t *testing.T) {
	raw, err := os.ReadFile("routes.go")
	if err != nil {
		t.Fatal(err)
	}
	for _, match := range regexp.MustCompile(`(?m)^\s*mux.HandleFunc\("(?:GET |POST )?([^"]+)"`).FindAllStringSubmatch(string(raw), -1) {
		if path := match[1]; path != "/api/login" && path != "/api/health" && policy[path] == nil {
			t.Error("missing rule", path)
		}
	}
	h := SetupRoutes(nil)
	for path, entries := range policy {
		for method, rule := range entries {
			r := httptest.NewRequest(method, path, nil)
			out := httptest.NewRecorder()
			h.ServeHTTP(out, r)
			if out.Code != 401 {
				t.Errorf("%s %s unauthenticated %d", method, path, out.Code)
			}
			if allowed(&services.Claims{UserID: 1, RoleID: 2}, path, method) != (rule == "session") {
				t.Errorf("default grant %s", path)
			}
		}
	}
	if allowed(&services.Claims{UserID: 1, RoleID: 1}, "/unknown", "GET") {
		t.Error("unknown route allowed")
	}
}
func TestLimitsAndOrigin(t *testing.T) {
	var l limiter
	now := time.Now()
	for range 8 {
		if !l.allow(" User ", now) {
			t.Fatal("early rejection")
		}
	}
	if l.allow("USER", now) || !l.allow("user", now.Add(time.Minute)) {
		t.Fatal("limit not temporary")
	}
	nonce := strings.Repeat("a", 64)
	h := LocalOnly(SetupRoutes(nil), true, nonce)
	for _, c := range []struct {
		origin, key string
		status      int
	}{{"", "", 403}, {"", nonce, 413}, {"null", "", 403}, {"https://example.org", nonce, 403}, {"null", nonce, 413}} {
		r := httptest.NewRequest("POST", "http://127.0.0.1:8080/api/login", strings.NewReader(strings.Repeat("x", 4097)))
		r.Header.Set("Origin", c.origin)
		r.Header.Set("X-Axon-Client", c.key)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != c.status {
			t.Errorf("unexpected origin/size result %d", w.Code)
		}
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/test", func(w http.ResponseWriter, r *http.Request) { http.Error(w, "SQL data", 500) })
	w := httptest.NewRecorder()
	secure(mux).ServeHTTP(w, httptest.NewRequest("GET", "/test", nil))
	if strings.Contains(w.Body.String(), "SQL data") || w.Header().Get("X-Request-ID") == "" {
		t.Fatal("unsafe response")
	}
}
