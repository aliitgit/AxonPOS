package handlers

import (
	"database/sql"
	"encoding/json"
	"net/http"
)

type TestResponse struct {
	ID      int    `json:"id"`
	Message string `json:"message"`
}

// دالة لجلب البيانات من جدول TestConnection
func GetTestMessage(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")

		// استعلام لجلب أول سجل من الجدول
		var id int
		var message string
		query := "SELECT TOP (1) Id, Message FROM TestConnection"
		
		err := db.QueryRow(query).Scan(&id, &message)
		if err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": "فشل جلب البيانات من القاعدة"})
			return
		}

		// إرجاع البيانات بصيغة JSON
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(TestResponse{
			ID:      id,
			Message: message,
		})
	}
}