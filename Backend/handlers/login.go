package handlers

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"casher/services"
)

// يكتب JSON موحداً: { "success": bool, "message": "...", ... }
func writeAuthJSON(w http.ResponseWriter, status int, payload map[string]interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(payload)
}

func LoginHandler(db *sql.DB, w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeAuthJSON(w, http.StatusMethodNotAllowed, map[string]interface{}{
			"success": false, "message": "Method not allowed",
		})
		return
	}

	var req services.LoginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeAuthJSON(w, http.StatusBadRequest, map[string]interface{}{
			"success": false, "message": "بيانات غير صالحة",
		})
		return
	}

	// استدعاء دالة المصادقة (ترجع التوكن + بيانات المستخدم)
	if len(req.Password) > 72 || len(req.Password) == 0 || len(req.Username) > 200 || strings.TrimSpace(req.Username) == "" {
		writeAuthJSON(w, 401, map[string]any{"success": false, "message": services.ErrInvalidCredentials.Error()})
		return
	}
	result, err := services.AuthenticateUser(r.Context(), db, req)
	if err != nil {
		status := http.StatusInternalServerError
		message := "حدث خطأ داخلي، يرجى المحاولة لاحقاً"

		switch {
		case errors.Is(err, services.ErrInvalidCredentials):
			status, message = http.StatusUnauthorized, err.Error()
		}

		writeAuthJSON(w, status, map[string]interface{}{"success": false, "message": message})
		return
	}

	// إرجاع التوكن وبيانات المستخدم بنجاح
	writeAuthJSON(w, http.StatusOK, map[string]interface{}{
		"success": true,
		"message": "تم تسجيل الدخول بنجاح",
		"token":   result.Token,
		"user":    result.User,
	})
}
