package main

import (
	"casher/licensing"
	"casher/routes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLockedBusinessRouter(t *testing.T) {
	m := licensing.NewManager(licensing.USBProvider{})
	h := protectedAPI(m, routes.SetupRoutes(nil), http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	for _, path := range []string{"/api/me", "/api/login", "/api/sales", "/api/sales/lists", "/api/returns", "/api/items", "/api/warehouses", "/api/accounts", "/api/customers", "/api/suppliers", "/api/reports", "/api/users", "/api/user-permissions", "/api/settings", "/api/health", "/api/health/", "/api/health/../sales", "/license/status", "/license/recheck", "/api/v1/test"} {
		for _, method := range []string{"GET", "POST", "PUT", "DELETE", "PATCH"} {
			r := httptest.NewRequest(method, path, nil)
			r.Header.Set("Authorization", "Bearer existing-session")
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if method == "GET" && path == "/api/health" && w.Code == 204 {
				continue
			}
			if method == "GET" && path == "/license/status" && w.Code == 200 {
				continue
			}
			if w.Code != 423 || !strings.Contains(w.Body.String(), "LICENSE_REQUIRED") {
				t.Fatalf("%s %s %d", method, path, w.Code)
			}
		}
	}
}
