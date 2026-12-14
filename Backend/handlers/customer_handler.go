package handlers

import (
	"casher/models"
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// GetCustomersHandler جلب جميع الزبائن غير المحذوفين
func GetCustomersHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		query := `
			SELECT id, name, phone, address, is_permanent, is_deleted, created_at 
			FROM Customers 
			WHERE is_deleted = 0 
			ORDER BY id ASC
		`
		rows, err := db.Query(query)
		if err != nil {
			http.Error(w, "فشل في جلب الزبائن: "+err.Error(), http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		customers := []models.Customer{}
		for rows.Next() {
			var c models.Customer
			var phoneNull, addressNull sql.NullString

			err := rows.Scan(
				&c.ID,
				&c.Name,
				&phoneNull,
				&addressNull,
				&c.IsPermanent,
				&c.IsDeleted,
				&c.CreatedAt,
			)
			if err != nil {
				continue
			}

			if phoneNull.Valid {
				c.Phone = &phoneNull.String
			}
			if addressNull.Valid {
				c.Address = &addressNull.String
			}

			customers = append(customers, c)
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success":   true,
			"customers": customers,
		})
	}
}

// CreateCustomerHandler إضافة زبون جديد
func CreateCustomerHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Name        string  `json:"name"`
			Phone       *string `json:"phone"`
			Address     *string `json:"address"`
			IsPermanent bool    `json:"is_permanent"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}

		if req.Name == "" {
			http.Error(w, "اسم الزبون مطلوب", http.StatusBadRequest)
			return
		}

		query := `
			INSERT INTO Customers (name, phone, address, is_permanent, is_deleted)
			OUTPUT INSERTED.id, INSERTED.created_at
			VALUES (@p1, @p2, @p3, @p4, 0)
		`

		var newID int
		var createdAt string
		err := db.QueryRow(query, req.Name, req.Phone, req.Address, req.IsPermanent).Scan(&newID, &createdAt)
		if err != nil {
			http.Error(w, "فشل في حفظ الزبون: "+err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم إضافة الزبون بنجاح",
			"id":      newID,
		})
	}
}

// UpdateCustomerHandler تحديث بيانات زبون
func UpdateCustomerHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idStr := r.URL.Query().Get("id")
		id, err := strconv.Atoi(idStr)
		if err != nil || id <= 0 {
			http.Error(w, "معرف الزبون غير صالح", http.StatusBadRequest)
			return
		}

		// 🛡️ حماية حجر الأساس (لا يمكن تعديل زبون نقدي رقم 1)
		if id == 1 {
			http.Error(w, "عذراً، لا يمكن تعديل أو المساس بحساب الزبون النقدي الأساسي", http.StatusForbidden)
			return
		}

		var req struct {
			Name        string  `json:"name"`
			Phone       *string `json:"phone"`
			Address     *string `json:"address"`
			IsPermanent bool    `json:"is_permanent"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}

		query := `
			UPDATE Customers 
			SET name = @p1, phone = @p2, address = @p3, is_permanent = @p4 
			WHERE id = @p5 AND is_deleted = 0
		`

		_, err = db.Exec(query, req.Name, req.Phone, req.Address, req.IsPermanent, id)
		if err != nil {
			http.Error(w, "فشل تحديث الزبون: "+err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم تحديث الزبون بنجاح",
		})
	}
}

// DeleteCustomerHandler الحذف الناعم للزبون
func DeleteCustomerHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idStr := r.URL.Query().Get("id")
		id, err := strconv.Atoi(idStr)
		if err != nil || id <= 0 {
			http.Error(w, "معرف الزبون غير صالح", http.StatusBadRequest)
			return
		}

		// 🛡️ حماية حجر الأساس (لا يمكن حذف زبون نقدي رقم 1 أبداً)
		if id == 1 {
			http.Error(w, "عذراً، لا يمكن حذف الزبون النقدي الأساسي للنظام", http.StatusForbidden)
			return
		}

		query := `UPDATE Customers SET is_deleted = 1 WHERE id = @p1`
		_, err = db.Exec(query, id)
		if err != nil {
			http.Error(w, "فشل حذف الزبون: "+err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "تم حذف الزبون بنجاح",
		})
	}
}


// UpdateCustomerBalanceHandler يحدّث الرصيد الفعلي للزبون ويسجل قيد التسوية في دفتر الحسابات
func UpdateCustomerBalanceHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		idStr := r.URL.Query().Get("id")
		customerID, err := strconv.Atoi(idStr)
		if err != nil || customerID <= 0 {
			http.Error(w, "معرف الزبون غير صالح", http.StatusBadRequest)
			return
		}

		// 🛡️ حماية حجر الأساس (لا يمكن تعديل رصيد زبون نقدي رقم 1)
		if customerID == 1 {
			http.Error(w, "عذراً، لا يمكن تعديل رصيد الحساب النقدي الأساسي", http.StatusForbidden)
			return
		}

		var req struct {
			TargetBalance   *float64 `json:"target_balance"`
			PreviousBalance *float64 `json:"previous_balance"`
			Diff            *float64 `json:"diff"`
			Notes           *string  `json:"notes"`
		}

		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "بيانات الطلب غير صالحة", http.StatusBadRequest)
			return
		}

		var cashierID *int
		if userID := r.Context().Value("user_id"); userID != nil {
			if id, ok := userID.(int); ok {
				cashierID = &id
			}
		}

		tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
		if err != nil {
			http.Error(w, "تعذر بدء معاملة تحديث الرصيد", http.StatusInternalServerError)
			return
		}
		defer tx.Rollback()

		// التحقق من الزبون وتحويله لحساب دائمي تلقائياً إذا تم ضبط رصيد له
		permCustomer, err := resolvePermanentCustomer(tx, &customerID, true, time.Now())
		if err != nil {
			if err == sql.ErrNoRows {
				http.Error(w, "الزبون المحدد غير موجود", http.StatusNotFound)
				return
			}
			log.Printf("UpdateCustomerBalance: resolve customer error: %v", err)
			http.Error(w, "فشل التحقق من حساب الزبون", http.StatusInternalServerError)
			return
		}
		if permCustomer == nil || !permCustomer.HasAccount {
			http.Error(w, "تعذر العثور على حساب نشط للزبون", http.StatusBadRequest)
			return
		}

		actualCurrentBalance := permCustomer.Balance

		var targetBalance float64
		if req.TargetBalance != nil {
			targetBalance = *req.TargetBalance
		} else if req.Diff != nil {
			targetBalance = actualCurrentBalance + *req.Diff
		} else {
			http.Error(w, "يجب إرسال قيمة الرصيد المطلوب (target_balance)", http.StatusBadRequest)
			return
		}

		if math.IsNaN(targetBalance) || math.IsInf(targetBalance, 0) {
			http.Error(w, "قيمة الرصيد غير صالحة", http.StatusBadRequest)
			return
		}

		diff := targetBalance - actualCurrentBalance
		updatedAt := time.Now()

		if math.Abs(diff) > moneyEpsilon {
			var debit, credit float64
			if diff > 0 {
				debit = diff // زيادة على ذمة الزبون (مدين)
			} else {
				credit = -diff // تخفيض من ذمة الزبون / له (دائن)
			}

			note := fmt.Sprintf(
				"تعديل رصيد الزبون (%s) من %g إلى %g",
				permCustomer.Name,
				actualCurrentBalance,
				targetBalance,
			)
			if req.Notes != nil && strings.TrimSpace(*req.Notes) != "" {
				note = strings.TrimSpace(*req.Notes)
			}

			if err := appendLedgerEntry(
				tx,
				permCustomer,
				updatedAt,
				"OPENING",
				nil,
				"",
				debit,
				credit,
				note,
				cashierID,
			); err != nil {
				log.Printf("UpdateCustomerBalance: appendLedgerEntry error: %v", err)
				http.Error(w, "فشل تسجيل قيد تعديل الرصيد في دفتر الحساب", http.StatusInternalServerError)
				return
			}
		}

		if err := tx.Commit(); err != nil {
			log.Printf("UpdateCustomerBalance: commit error: %v", err)
			http.Error(w, "فشل اعتماد تحديث الرصيد", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":            true,
			"message":            "تم تحديث رصيد الزبون وتسجيل القيد بنجاح",
			"customer_id":        permCustomer.ID,
			"previous_balance":   actualCurrentBalance,
			"current_balance":    permCustomer.Balance,
			"diff":               permCustomer.Balance - actualCurrentBalance,
			"updated_opening_at": updatedAt.Format(time.RFC3339),
		})
	}
}