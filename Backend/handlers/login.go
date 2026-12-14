package handlers

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"

	"casher/services"
)

// يكتب JSON موحداً: { "success": bool, "message": "...", ... }
func writeAuthJSON(w http.ResponseWriter, status int, payload map[string]interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(payload)
}

func LoginHandler(w http.ResponseWriter, r *http.Request) {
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
	result, err := services.AuthenticateUser(req)
	if err != nil {
		status := http.StatusInternalServerError
		message := "حدث خطأ داخلي، يرجى المحاولة لاحقاً"

		switch {
		case errors.Is(err, services.ErrInvalidCredentials):
			status, message = http.StatusUnauthorized, err.Error()
		case errors.Is(err, services.ErrAccountDisabled):
			status, message = http.StatusForbidden, err.Error()
		default:
			log.Printf("login error: %v", err)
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