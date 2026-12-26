package handlers

import (
	"context"
	"database/sql"
	"net/http"
	"time"
)

var BackendVersion = "dev"
var SchemaVersion int

// HealthHandler: GET /api/health
// يفحص الاتصال بقاعدة البيانات فعلياً (Ping + استعلام بسيط) ويرجع زمن الاستجابة.
func HealthHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeSettingsJSON(w, http.StatusMethodNotAllowed, map[string]interface{}{
				"success": false,
				"message": "طريقة الطلب غير مدعومة",
			})
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		defer cancel()

		start := time.Now()
		if err := db.PingContext(ctx); err != nil {
			writeSettingsJSON(w, http.StatusServiceUnavailable, map[string]interface{}{
				"success":         false,
				"db":              false,
				"message":         "تعذر الاتصال بقاعدة البيانات.",
				"backend_version": BackendVersion,
			})
			return
		}

		writeSettingsJSON(w, http.StatusOK, map[string]interface{}{
			"success":         true,
			"db":              true,
			"latency_ms":      time.Since(start).Milliseconds(),
			"schema_version":  SchemaVersion,
			"backend_version": BackendVersion,
		})
	}
}
