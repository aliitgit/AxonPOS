package handlers

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"casher/models"
)

func voucherJSONError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"success": false,
		"message": msg,
	})
}

// CreateReceiptVoucherHandler: POST /api/receipt-vouchers
func CreateReceiptVoucherHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		if r.Method != http.MethodPost {
			voucherJSONError(w, http.StatusMethodNotAllowed, "طريقة الطلب غير مدعومة")
			return
		}

		var req models.CreateReceiptVoucherRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			voucherJSONError(w, http.StatusBadRequest, "بيانات الطلب غير صالحة")
			return
		}

		if req.CustomerID <= 1 {
			voucherJSONError(w, http.StatusBadRequest, "يرجى اختيار زبون صحيح (لا يمكن إصدار سند قبض للزبون النقدي)")
			return
		}
		if !optionalText(w, &req.VoucherNumber, 50, "رقم السند") || !optionalText(w, &req.PaymentMethod, 30, "طريقة الدفع") || !optionalText(w, req.Notes, 500, "الملاحظات") {
			return
		}
		if req.ReceivedAmount <= 0 || !decimal4(req.ReceivedAmount) {
			voucherJSONError(w, http.StatusBadRequest, "مبلغ القبض يجب أن يكون أكبر من صفر")
			return
		}

		parsedDate, err := time.Parse("2006-01-02", strings.TrimSpace(req.VoucherDate))
		if err != nil {
			if req.VoucherDate != "" {
				voucherJSONError(w, 400, "تاريخ السند غير صالح")
				return
			}
			parsedDate = time.Now()
		}
		voucherDateStr := parsedDate.Format("2006-01-02")
		voucherTimeStr := time.Now().Format("15:04:05")

		payMethod := strings.TrimSpace(req.PaymentMethod)
		if payMethod == "" {
			payMethod = "cash"
		}

		var collectorID *int
		if uid := r.Context().Value("user_id"); uid != nil {
			if id, ok := uid.(int); ok && id > 0 {
				collectorID = &id
			}
		}

		tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
		if err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "تعذر بدء معاملة النظام")
			return
		}
		defer tx.Rollback()
		if !reserve(w, r, tx) {
			return
		}

		// 1. جلب اسم المستخدم القابض (إن وجد)
		var collectorName *string
		if collectorID != nil {
			var uName string
			if uErr := tx.QueryRow(`SELECT COALESCE(NULLIF(full_name, ''), username) FROM users WHERE id = @p1`, *collectorID).Scan(&uName); uErr == nil && strings.TrimSpace(uName) != "" {
				collectorName = &uName
			}
		}

		// 2. قفل الزبون وحسابه الدائمي
		permCustomer, err := resolvePermanentCustomer(tx, &req.CustomerID, true, parsedDate)
		if err != nil {
			if err == sql.ErrNoRows {
				voucherJSONError(w, http.StatusNotFound, "الزبون غير موجود")
				return
			}
			log.Printf("CreateReceiptVoucher resolve customer error: %T", err)
			voucherJSONError(w, http.StatusInternalServerError, "فشل التحقق من حساب الزبون")
			return
		}

		previousBalance := permCustomer.Balance
		remainingBalance := previousBalance - req.ReceivedAmount

		// 3. توليد أو التحقق من رقم السند
		// 3. توليد أو التحقق من رقم السند (تصاعدي من 1 بدون أي زوائد)
		voucherNum := strings.TrimSpace(req.VoucherNumber)
		if voucherNum == "" {
			var nextSeq int64
			err = tx.QueryRow(`
		SELECT ISNULL(MAX(TRY_CAST(LTRIM(RTRIM(voucher_number)) AS BIGINT)), 0) + 1
		FROM dbo.receiptVouchers WITH (UPDLOCK, HOLDLOCK)
		WHERE TRY_CAST(LTRIM(RTRIM(voucher_number)) AS BIGINT) IS NOT NULL
	`).Scan(&nextSeq)
			if err != nil {
				voucherJSONError(w, http.StatusInternalServerError, "فشل توليد رقم سند القبض")
				return
			}
			if nextSeq < 1 {
				nextSeq = 1
			}
			voucherNum = strconv.FormatInt(nextSeq, 10)
		}

		var dupCount int
		if err = tx.QueryRow(`
			SELECT COUNT(*) FROM dbo.receiptVouchers WITH (UPDLOCK, HOLDLOCK)
			WHERE voucher_number = @p1 AND is_cancelled = 0`, voucherNum).Scan(&dupCount); err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "تعذر التحقق من رقم السند")
			return
		}
		if dupCount > 0 {
			voucherJSONError(w, http.StatusConflict, fmt.Sprintf("رقم السند %s مستخدم مسبقاً", voucherNum))
			return
		}

		// 4. تسجيل قيد PAYMENT في dbo.customerLedger وتحديث dbo.customerAccounts
		noteText := fmt.Sprintf("سند قبض رقم %s", voucherNum)
		if req.Notes != nil && strings.TrimSpace(*req.Notes) != "" {
			if full := fmt.Sprintf("سند قبض رقم %s — %s", voucherNum, strings.TrimSpace(*req.Notes)); fits(full, 300) {
				noteText = full
			}
		}

		var ledgerEntryID int64
		err = tx.QueryRow(`
			INSERT INTO dbo.customerLedger
				(account_id, customer_id, entry_date, entry_type, sale_id, invoice_number,
				 debit, credit, balance_before, balance_after, notes, created_by)
			OUTPUT INSERTED.id
			VALUES
				(@p1, @p2, @p3, 'PAYMENT', NULL, @p4, 0, @p5, @p6, @p7, @p8, @p9)
		`,
			permCustomer.AccountID,
			permCustomer.ID,
			parsedDate,
			voucherNum,
			req.ReceivedAmount,
			previousBalance,
			remainingBalance,
			noteText,
			collectorID,
		).Scan(&ledgerEntryID)
		if err != nil {
			log.Printf("CreateReceiptVoucher ledger error: %T", err)
			voucherJSONError(w, http.StatusInternalServerError, "فشل تسجيل قيد القبض في دفتر الحسابات")
			return
		}

		if _, err = tx.Exec(`
			UPDATE dbo.customerAccounts
			SET current_balance = @p1
			WHERE id = @p2
		`, remainingBalance, permCustomer.AccountID); err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "فشل تحديث رصيد الزبون")
			return
		}

		// 5. إدخال سجل السند في dbo.receiptVouchers
		var voucherID int64
		err = tx.QueryRow(`
			INSERT INTO dbo.receiptVouchers (
				voucher_number, voucher_date, voucher_time, customer_id, account_id, ledger_entry_id,
				previous_balance, received_amount, remaining_balance, payment_method,
				notes, collected_by, collected_by_name, is_cancelled, created_at
			)
			OUTPUT INSERTED.id
			VALUES (
				@p1, @p2, @p3, @p4, @p5, @p6,
				@p7, @p8, @p9, @p10,
				@p11, @p12, @p13, 0, GETDATE()
			)
		`,
			voucherNum,
			voucherDateStr,
			voucherTimeStr,
			permCustomer.ID,
			permCustomer.AccountID,
			ledgerEntryID,
			previousBalance,
			req.ReceivedAmount,
			remainingBalance,
			payMethod,
			req.Notes,
			collectorID,
			collectorName,
		).Scan(&voucherID)
		if err != nil {
			log.Printf("CreateReceiptVoucher insert error: %T", err)
			voucherJSONError(w, http.StatusInternalServerError, "فشل حفظ سند القبض")
			return
		}

		if err := tx.Commit(); err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "فشل اعتماد سند القبض")
			return
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":           true,
			"message":           "تم حفظ سند القبض وتحديث رصيد الزبون بنجاح",
			"id":                voucherID,
			"voucher_number":    voucherNum,
			"previous_balance":  previousBalance,
			"received_amount":   req.ReceivedAmount,
			"remaining_balance": remainingBalance,
		})
	}
}

// GetReceiptVouchersHandler: GET /api/receipt-vouchers?customer_id=&from=&to=&include_cancelled=0
func GetReceiptVouchersHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		if r.Method != http.MethodGet {
			voucherJSONError(w, http.StatusMethodNotAllowed, "طريقة الطلب غير مدعومة")
			return
		}

		q := r.URL.Query()
		customerIDStr := strings.TrimSpace(q.Get("customer_id"))
		collectorIDStr := strings.TrimSpace(q.Get("collected_by"))
		fromDate := strings.TrimSpace(q.Get("from"))
		toDate := strings.TrimSpace(q.Get("to"))
		includeCancelled := q.Get("include_cancelled") == "1"

		where := []string{"1=1"}
		args := []interface{}{}
		argIdx := 1

		if !includeCancelled {
			where = append(where, "rv.is_cancelled = 0")
		}
		if customerIDStr != "" {
			if cid, err := strconv.Atoi(customerIDStr); err == nil && cid > 0 {
				where = append(where, fmt.Sprintf("rv.customer_id = @p%d", argIdx))
				args = append(args, cid)
				argIdx++
			}
		}
		if collectorIDStr != "" {
			if uid, err := strconv.Atoi(collectorIDStr); err == nil && uid > 0 {
				where = append(where, fmt.Sprintf("rv.collected_by = @p%d", argIdx))
				args = append(args, uid)
				argIdx++
			}
		}
		if fromDate != "" {
			where = append(where, fmt.Sprintf("rv.voucher_date >= @p%d", argIdx))
			args = append(args, fromDate)
			argIdx++
		}
		if toDate != "" {
			where = append(where, fmt.Sprintf("rv.voucher_date <= @p%d", argIdx))
			args = append(args, toDate)
			argIdx++
		}

		query := fmt.Sprintf(`
			SELECT
				rv.id,
				rv.voucher_number,
				CONVERT(VARCHAR(10), rv.voucher_date, 23),
				CONVERT(VARCHAR(8), rv.voucher_time, 108),
				rv.customer_id,
				COALESCE(c.name, 'زبون'),
				c.phone,
				rv.account_id,
				rv.ledger_entry_id,
				rv.previous_balance,
				rv.received_amount,
				rv.remaining_balance,
				rv.payment_method,
				rv.notes,
				rv.collected_by,
				COALESCE(rv.collected_by_name, u.full_name, u.username),
				rv.is_cancelled,
				rv.created_at
			FROM dbo.receiptVouchers rv
			LEFT JOIN dbo.Customers c ON c.id = rv.customer_id
			LEFT JOIN users u ON u.id = rv.collected_by
			WHERE %s
			ORDER BY rv.voucher_date DESC, rv.id DESC
		`, strings.Join(where, " AND "))

		rows, err := db.QueryContext(r.Context(), query, args...)
		if err != nil {
			log.Printf("GetReceiptVouchers query error: %T", err)
			voucherJSONError(w, http.StatusInternalServerError, "تعذر جلب سندات القبض")
			return
		}
		defer rows.Close()

		vouchers := make([]models.ReceiptVoucher, 0)
		totalCollected := 0.0

		for rows.Next() {
			var v models.ReceiptVoucher
			var phone, notes, collectorName sql.NullString
			var accountID, collectedBy sql.NullInt64
			var ledgerID sql.NullInt64

			if err := rows.Scan(
				&v.ID,
				&v.VoucherNumber,
				&v.VoucherDate,
				&v.VoucherTime,
				&v.CustomerID,
				&v.CustomerName,
				&phone,
				&accountID,
				&ledgerID,
				&v.PreviousBalance,
				&v.ReceivedAmount,
				&v.RemainingBalance,
				&v.PaymentMethod,
				&notes,
				&collectedBy,
				&collectorName,
				&v.IsCancelled,
				&v.CreatedAt,
			); err != nil {
				continue
			}

			if phone.Valid {
				v.CustomerPhone = &phone.String
			}
			if accountID.Valid {
				id := int(accountID.Int64)
				v.AccountID = &id
			}
			if ledgerID.Valid {
				v.LedgerEntryID = &ledgerID.Int64
			}
			if notes.Valid {
				v.Notes = &notes.String
			}
			if collectedBy.Valid {
				id := int(collectedBy.Int64)
				v.CollectedBy = &id
			}
			if collectorName.Valid {
				v.CollectedByName = &collectorName.String
			}

			if !v.IsCancelled {
				totalCollected += v.ReceivedAmount
			}
			vouchers = append(vouchers, v)
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":         true,
			"vouchers":        vouchers,
			"count":           len(vouchers),
			"total_collected": totalCollected,
		})
	}
}

// CancelReceiptVoucherHandler: DELETE /api/receipt-vouchers/{id}
func CancelReceiptVoucherHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		if r.Method != http.MethodDelete && r.Method != http.MethodPost {
			voucherJSONError(w, http.StatusMethodNotAllowed, "طريقة الطلب غير مدعومة")
			return
		}

		parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
		idStr := ""
		if len(parts) > 0 {
			idStr = parts[len(parts)-1]
		}
		voucherID, err := strconv.ParseInt(idStr, 10, 64)
		if err != nil || voucherID <= 0 {
			voucherJSONError(w, http.StatusBadRequest, "معرف السند غير صالح")
			return
		}

		var body struct {
			Reason string `json:"reason"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if !optionalText(w, &body.Reason, 300, "سبب الإلغاء") {
			return
		}

		var userIDPtr *int
		if uid := r.Context().Value("user_id"); uid != nil {
			if id, ok := uid.(int); ok && id > 0 {
				userIDPtr = &id
			}
		}

		tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
		if err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "تعذر بدء المعاملة")
			return
		}
		defer tx.Rollback()
		if !reserve(w, r, tx) {
			return
		}

		var (
			voucherNumber  string
			customerID     int
			receivedAmount float64
			isCancelled    bool
		)
		err = tx.QueryRow(`
			SELECT voucher_number, customer_id, received_amount, is_cancelled
			FROM dbo.receiptVouchers WITH (UPDLOCK, HOLDLOCK)
			WHERE id = @p1
		`, voucherID).Scan(&voucherNumber, &customerID, &receivedAmount, &isCancelled)
		if err == sql.ErrNoRows {
			voucherJSONError(w, http.StatusNotFound, "سند القبض غير موجود")
			return
		}
		if err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "تعذر قراءة بيانات السند")
			return
		}
		if isCancelled {
			voucherJSONError(w, http.StatusConflict, "هذا السند ملغى مسبقاً")
			return
		}

		permCustomer, err := getActivePermanentCustomer(tx, &customerID)
		if err != nil || permCustomer == nil {
			voucherJSONError(w, http.StatusBadRequest, "تعذر الوصول لحساب الزبون لإلغاء السند")
			return
		}

		// عكس مبلغ القبض كمدين (debit = receivedAmount) في دفتر الزبون لإرجاع الرصيد السابق
		cancelNote := fmt.Sprintf("إلغاء سند قبض رقم %s", voucherNumber)
		if strings.TrimSpace(body.Reason) != "" {
			if full := cancelNote + " — السبب: " + strings.TrimSpace(body.Reason); fits(full, 300) {
				cancelNote = full
			}
		}

		if err := appendLedgerEntry(
			tx,
			permCustomer,
			time.Now(),
			"ADJUSTMENT",
			nil,
			voucherNumber,
			receivedAmount, // إعادة المبلغ لذمة الزبون
			0,
			cancelNote,
			userIDPtr,
		); err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "فشل تسجيل قيد إلغاء السند في دفتر الحساب")
			return
		}

		if _, err := tx.Exec(`
			UPDATE dbo.receiptVouchers
			SET is_cancelled = 1,
			    cancelled_at = GETDATE(),
			    cancelled_by = @p1,
			    cancel_reason = @p2,
			    updated_at = GETDATE()
			WHERE id = @p3
		`, userIDPtr, strings.TrimSpace(body.Reason), voucherID); err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "فشل تحديث حالة إلغاء السند")
			return
		}

		if err := tx.Commit(); err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "فشل اعتماد إلغاء السند")
			return
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":     true,
			"message":     "تم إلغاء سند القبض وإعادة المبلغ إلى رصيد الزبون",
			"new_balance": permCustomer.Balance,
		})
	}
}

func UpdateReceiptVoucherHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")

		if r.Method != http.MethodPut && r.Method != http.MethodPatch {
			voucherJSONError(w, http.StatusMethodNotAllowed, "طريقة الطلب غير مدعومة")
			return
		}

		parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
		idStr := ""
		if len(parts) > 0 {
			idStr = parts[len(parts)-1]
		}
		voucherID, err := strconv.ParseInt(idStr, 10, 64)
		if err != nil || voucherID <= 0 {
			voucherJSONError(w, http.StatusBadRequest, "معرف السند غير صالح")
			return
		}

		var req struct {
			VoucherNumber  string  `json:"voucher_number"`
			VoucherDate    string  `json:"voucher_date"`
			ReceivedAmount float64 `json:"received_amount"`
			PaymentMethod  string  `json:"payment_method"`
			Notes          *string `json:"notes"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			voucherJSONError(w, http.StatusBadRequest, "بيانات التعديل غير صالحة")
			return
		}
		if !optionalText(w, &req.VoucherNumber, 50, "رقم السند") || !optionalText(w, &req.PaymentMethod, 30, "طريقة الدفع") || !optionalText(w, req.Notes, 500, "الملاحظات") {
			return
		}
		if req.ReceivedAmount <= 0 || !decimal4(req.ReceivedAmount) {
			voucherJSONError(w, http.StatusBadRequest, "مبلغ القبض يجب أن يكون أكبر من صفر")
			return
		}

		var userIDPtr *int
		if uid := r.Context().Value("user_id"); uid != nil {
			if id, ok := uid.(int); ok && id > 0 {
				userIDPtr = &id
			}
		}

		tx, err := db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelSerializable})
		if err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "تعذر بدء المعاملة")
			return
		}
		defer tx.Rollback()
		if !reserve(w, r, tx) {
			return
		}

		var (
			oldNumber   string
			oldDate     string
			customerID  int
			prevBalance float64
			oldAmount   float64
			oldMethod   string
			oldNotes    sql.NullString
			isCancelled bool
		)
		err = tx.QueryRow(`
			SELECT voucher_number, CONVERT(VARCHAR(10), voucher_date, 23), customer_id,
			       previous_balance, received_amount, payment_method, notes, is_cancelled
			FROM dbo.receiptVouchers WITH (UPDLOCK, HOLDLOCK)
			WHERE id = @p1
		`, voucherID).Scan(&oldNumber, &oldDate, &customerID, &prevBalance, &oldAmount, &oldMethod, &oldNotes, &isCancelled)
		if err == sql.ErrNoRows {
			voucherJSONError(w, http.StatusNotFound, "السند غير موجود")
			return
		}
		if err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "تعذر قراءة بيانات السند")
			return
		}
		if isCancelled {
			voucherJSONError(w, http.StatusBadRequest, "لا يمكن تعديل سند ملغى")
			return
		}

		newNumber := strings.TrimSpace(req.VoucherNumber)
		if newNumber == "" {
			newNumber = oldNumber
		}

		var dupCount int
		if err = tx.QueryRow(`
			SELECT COUNT(*)
			FROM dbo.receiptVouchers WITH (UPDLOCK, HOLDLOCK)
			WHERE voucher_number = @p1 AND is_cancelled = 0 AND id <> @p2
		`, newNumber, voucherID).Scan(&dupCount); err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "تعذر التحقق من رقم السند")
			return
		}
		if dupCount > 0 {
			voucherJSONError(w, http.StatusConflict, fmt.Sprintf("رقم السند %s مستخدم مسبقاً", newNumber))
			return
		}

		newDate := strings.TrimSpace(req.VoucherDate)
		if _, parseErr := time.Parse("2006-01-02", newDate); parseErr != nil || newDate == "" {
			if newDate != "" {
				voucherJSONError(w, 400, "تاريخ السند غير صالح")
				return
			}
			newDate = oldDate
		}

		newMethod := strings.TrimSpace(req.PaymentMethod)
		if newMethod == "" {
			newMethod = oldMethod
		}

		var newNotes *string
		if req.Notes != nil {
			trimmed := strings.TrimSpace(*req.Notes)
			if trimmed != "" {
				newNotes = &trimmed
			}
		} else if oldNotes.Valid {
			s := oldNotes.String
			newNotes = &s
		}

		// تسوية الفارق المالي في دفتر الحساب ورصيد الزبون
		// تسوية الفارق المالي في دفتر الحساب ورصيد الزبون
		diff := req.ReceivedAmount - oldAmount
		if diff != 0 {
			permCustomer, err := getActivePermanentCustomer(tx, &customerID)
			if err != nil || permCustomer == nil {
				voucherJSONError(w, http.StatusBadRequest, "تعذر الوصول لحساب الزبون")
				return
			}

			var debit, credit float64
			if diff > 0 {
				credit = diff
			} else {
				debit = -diff
			}

			noteAdjust := fmt.Sprintf("تعديل سند قبض رقم %s (من %g إلى %g)", newNumber, oldAmount, req.ReceivedAmount)
			if err := appendLedgerEntry(tx, permCustomer, time.Now(), "ADJUSTMENT", nil, newNumber, debit, credit, noteAdjust, userIDPtr); err != nil {
				voucherJSONError(w, http.StatusInternalServerError, "فشل تسجيل قيد التعديل في دفتر الحساب")
				return
			}
		}

		newRemaining := prevBalance - req.ReceivedAmount
		if _, err := tx.Exec(`
			UPDATE dbo.receiptVouchers
			SET voucher_number = @p1,
			    voucher_date = @p2,
			    received_amount = @p3,
			    remaining_balance = @p4,
			    payment_method = @p5,
			    notes = @p6,
			    updated_at = GETDATE()
			WHERE id = @p7
		`, newNumber, newDate, req.ReceivedAmount, newRemaining, newMethod, newNotes, voucherID); err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "فشل تحديث السند")
			return
		}

		if err := tx.Commit(); err != nil {
			voucherJSONError(w, http.StatusInternalServerError, "فشل اعتماد التعديل")
			return
		}

		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"success":           true,
			"message":           "تم تعديل سند القبض وتسوية رصيد الزبون بنجاح",
			"remaining_balance": newRemaining,
		})
	}
}
