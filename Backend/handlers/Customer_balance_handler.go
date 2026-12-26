package handlers

import (
	"database/sql"
	"encoding/json"
	"log"
	"net/http"
	"strconv"

	"casher/models"
)

// GetCustomerBalanceHandler: GET /api/customers/balance?customer_id=N
func GetCustomerBalanceHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			saleJSONError(w, http.StatusMethodNotAllowed, "طريقة الطلب غير مدعومة")
			return
		}

		customerID, err := strconv.Atoi(r.URL.Query().Get("customer_id"))
		if err != nil || customerID <= 0 {
			saleJSONError(w, http.StatusBadRequest, "معرف الزبون غير صحيح")
			return
		}

		balance, err := models.GetCustomerBalanceSummary(db, customerID)
		if err == sql.ErrNoRows {
			saleJSONError(w, http.StatusNotFound, "الزبون غير موجود")
			return
		}
		if err != nil {
			log.Printf("GetCustomerBalanceHandler: %T", err)
			saleJSONError(w, http.StatusInternalServerError, "تعذر جلب رصيد الزبون")
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"balance": balance,
		})
	}
}
