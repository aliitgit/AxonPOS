package handlers

import (
	"context"
	"database/sql"
	"net/http"
	"time"
)

var BackendVersion = "dev"

// HealthHandler: GET /api/health
// يفحص الاتصال بقاعدة البيانات فعلياً (Ping + استعلام بسيط) ويرجع زمن الاستجابة واسم المشروع.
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

		var projectName string
		// الاستعلام اختياري: فشله (مثلاً قبل تنفيذ الـ migration) لا يعني أن القاعدة معطلة
		_ = db.QueryRowContext(ctx,
			`SELECT TOP 1 ISNULL(project_name, N'') FROM dbo.SystemSettings ORDER BY id ASC`,
		).Scan(&projectName)

		writeSettingsJSON(w, http.StatusOK, map[string]interface{}{
			"success":         true,
			"db":              true,
			"latency_ms":      time.Since(start).Milliseconds(),
			"project_name":    projectName,
			"backend_version": BackendVersion,
		})
	}
}
