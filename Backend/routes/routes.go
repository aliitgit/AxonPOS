package routes

import (
	"casher/handlers"
	"casher/services"
	"database/sql"
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

type ctxKey string

const claimsKey ctxKey = "claims"

// SetupRoutes يُرجع http.Handler يضم كل مسارات النظام
func SetupRoutes(db *sql.DB) http.Handler {
	mux := http.NewServeMux()

	// تهيئة هاندلر المستخدمين للتعامل مع الـ CRUD
	userHandler := handlers.NewUserHandler(db)

	requireAuth := func(next http.HandlerFunc) http.HandlerFunc { return guard(db, next) }
	mux.HandleFunc("POST /api/login", func(w http.ResponseWriter, r *http.Request) { handlers.LoginHandler(db, w, r) })
	var changes limiter
	mux.HandleFunc("/api/me/password", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		claims := r.Context().Value(claimsKey).(*services.Claims)
		if !changes.allow(claims.Username, time.Now()) {
			reject(w, 429, "محاولات كثيرة. أعد المحاولة بعد دقيقة")
			return
		}
		userHandler.ChangeOwnPassword(w, r)
	}))
	mux.HandleFunc("/api/logout", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		claims := r.Context().Value(claimsKey).(*services.Claims)
		if _, err := db.ExecContext(r.Context(), "DELETE FROM dbo.AxonSessions WHERE session_id=@p1 AND user_id=@p2", claims.ID, claims.UserID); err != nil {
			w.WriteHeader(500)
			return
		}
		w.WriteHeader(204)
	}))

	// 4. مسار محمي بالتوكن — لجلب بيانات المستخدم الحالي من الـ Claims مباشرة
	mux.HandleFunc("GET /api/me", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		claims, _ := r.Context().Value(claimsKey).(*services.Claims)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"user": map[string]interface{}{
				"id":          claims.UserID,
				"username":    claims.Username,
				"role_id":     claims.RoleID,
				"role_name":   claims.RoleName,
				"permissions": claims.Permissions, // 👈 تمرير الصلاحيات المخزنة في التوكن للواجهة
			},
		})
	}))

	// 5. ربط مسارات الـ Users وحمايتها حصراً باستخدام دالة requireAuth الاحترافية
	mux.HandleFunc("/api/users", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "GET":
			userHandler.GetUsers(w, r)
		case "POST":
			userHandler.CreateUser(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	mux.HandleFunc("/api/users/", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "PUT":
			userHandler.UpdateUser(w, r)
		case "DELETE":
			userHandler.DeleteUser(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	///////////////////permission routes//////////////////////
	mux.HandleFunc("/api/permissions", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "GET":
			handlers.GetPermissions(db)(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	mux.HandleFunc("/api/user-permissions", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "GET": // 👈 إضافة دعم GET لجلب صلاحيات المستخدم
			handlers.GetUserPermissionsHandler(db)(w, r)
		case "PUT", "POST":
			handlers.UpdateUserPermissionsHandler(db)(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	////////////////////////////////////////////////////////////////////////////////

	/////////////////////Category routes//////////////////////

	mux.HandleFunc("/api/categories", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "GET": // جلب جميع الأصناف
			handlers.GetCategoriesHandler(db)(w, r)
		case "POST": // إضافة صنف جديد
			handlers.CreateCategoryHandler(db)(w, r)
		case "PUT": // تعديل صنف (مثال: /api/categories?id=1)
			handlers.UpdateCategoryHandler(db)(w, r)
		case "DELETE": // حذف صنف (مثال: /api/categories?id=1)
			handlers.DeleteCategoryHandler(db)(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	////////////////////////////////////////////////////////////////////////////////////////

	//////////////////////Supplier routes//////////////////////

	mux.HandleFunc("/api/suppliers", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "GET":
			handlers.GetSuppliersHandler(db)(w, r)
		case "POST":
			handlers.CreateSupplierHandler(db)(w, r)
		case "PUT":
			handlers.UpdateSupplierHandler(db)(w, r)
		case "DELETE":
			handlers.DeleteSupplierHandler(db)(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	///////////////////////////////////////////////////////////////////////////////////////////////////////

	////////////////////////Unit routes//////////////////////

	mux.HandleFunc("/api/units", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "GET":
			handlers.GetUnitsHandler(db)(w, r)
		case "POST":
			handlers.CreateUnitHandler(db)(w, r)
		case "PUT":
			handlers.UpdateUnitHandler(db)(w, r)
		case "DELETE":
			handlers.DeleteUnitHandler(db)(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	///////////////////////////////////////////////////////////////////////////////////////////////////////

	//////////////////////Warehouse routes//////////////////////

	mux.HandleFunc("/api/warehouses", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "GET":
			handlers.GetWarehousesHandler(db)(w, r)
		case "POST":
			handlers.CreateWarehouseHandler(db)(w, r)
		case "PUT":
			handlers.UpdateWarehouseHandler(db)(w, r)
		case "DELETE":
			handlers.DeleteWarehouseHandler(db)(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	///////////////////////////////////////////////////////////////////////////////////////////////////////

	////////////////////// User Warehouses Permissions Routes //////////////////////

	mux.HandleFunc("/api/user-warehouses", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "GET":
			handlers.GetUserWarehousesHandler(db)(w, r)
		case "POST", "PUT":
			handlers.UpdateUserWarehousesHandler(db)(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	///////////////////////////////////////////////////////////////////////////////////////////////////////

	// ------------------ Items Routes ------------------
	itemHandler := handlers.NewItemHandler(db)

	mux.HandleFunc("/api/items", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case "GET":
			if r.URL.Query().Get("id") != "" {
				itemHandler.GetItem(w, r) // تفاصيل مادة واحدة للتعديل
			} else {
				itemHandler.GetItems(w, r)
			}
		case "POST":
			itemHandler.CreateItem(w, r)
		case "PUT":
			itemHandler.UpdateItem(w, r)
		case "DELETE":
			itemHandler.DeleteItem(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	// مسار البحث السريع بالباركود للـ POS

	mux.HandleFunc("/api/items/barcode", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "GET" {
			itemHandler.GetItemByBarcode(w, r)
		} else {
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	///////////////////////////////////////////////////////////////////////////////////////////////////////

	// ------------------ Customers Routes ------------------

	// ------------------ Customers Routes ------------------

	mux.HandleFunc("/api/customers", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			handlers.GetCustomersHandler(db)(w, r)
		case http.MethodPost:
			handlers.CreateCustomerHandler(db)(w, r)
		case http.MethodPut:
			handlers.UpdateCustomerHandler(db)(w, r)
		case http.MethodDelete:
			handlers.DeleteCustomerHandler(db)(w, r)
		default:
			http.Error(w, "طريقة الطلب غير مدعومة", http.StatusMethodNotAllowed)
		}
	}))

	mux.HandleFunc("/api/customers/", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		trimmed := strings.Trim(strings.TrimPrefix(r.URL.Path, "/api/customers/"), "/")
		parts := strings.Split(trimmed, "/")

		// PUT /api/customers/{id}/opening-balance
		if len(parts) == 2 && parts[1] == "opening-balance" {
			if r.Method != http.MethodPut {
				http.Error(w, "طريقة الطلب غير مدعومة", http.StatusMethodNotAllowed)
				return
			}
			q := r.URL.Query()
			q.Set("id", parts[0])
			r.URL.RawQuery = q.Encode()
			handlers.UpdateCustomerBalanceHandler(db)(w, r)
			return
		}

		// GET /api/customers/{id}/statement (إذا كان كشف الحساب ممرراً عبر هذا المسار)
		if len(parts) == 2 && parts[1] == "statement" {
			if r.Method != http.MethodGet {
				http.Error(w, "طريقة الطلب غير مدعومة", http.StatusMethodNotAllowed)
				return
			}
			handlers.GetCustomerStatement(db, parts[0])(w, r)
			return
		}

		http.NotFound(w, r)
	}))

	///////////////////////////////////////////////////////////////////////////////////////////////////////

	// ------------------ Sales / POS Routes ------------------

	salesList := handlers.GetSalesHandler(db)
	salesCreate := handlers.CreateSaleHandler(db)
	saleByID := handlers.GetSaleByIdHandler(db)
	saleUpdate := handlers.UpdateSaleHandler(db)
	saleDelete := handlers.DeleteSaleHandler(db)

	mux.HandleFunc("/api/sales", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			salesList(w, r)
		case http.MethodPost:
			salesCreate(w, r)
		default:
			http.Error(w, "طريقة الطلب غير مدعومة", http.StatusMethodNotAllowed)
		}
	}))

	mux.HandleFunc("/api/sales/", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			saleByID(w, r)
		case http.MethodPut:
			saleUpdate(w, r)
		case http.MethodDelete:
			saleDelete(w, r)
		default:
			http.Error(w, "طريقة الطلب غير مدعومة", http.StatusMethodNotAllowed)
		}
	}))

	mux.HandleFunc("/api/customers/balance", requireAuth(handlers.GetCustomerBalanceHandler(db)))

	///////////////////////////////////////////////////////////////////////////////////////////////////////

	// // ---------------------- customer_statement_ ---------------------------------//

	// mux.HandleFunc("/api/customers/", requireAuth(func(w http.ResponseWriter, r *http.Request) {
	// 	path := strings.TrimPrefix(r.URL.Path, "/api/customers/")
	// 	parts := strings.Split(strings.Trim(path, "/"), "/")

	// 	// مثال: /api/customers/12/statement
	// 	if len(parts) == 2 && parts[1] == "statement" {
	// 		if r.Method != http.MethodGet {
	// 			http.Error(w, "طريقة الطلب غير مدعومة", http.StatusMethodNotAllowed)
	// 			return
	// 		}
	// 		handlers.GetCustomerStatement(db, parts[0])(w, r)
	// 		return
	// 	}

	// 	http.NotFound(w, r)
	// }))
	///////////////////////////////////////////////////////////////////////////////////////////////////////

	//-----------------------------سندات القبض --------------------------------//
	createReceiptVoucher := handlers.CreateReceiptVoucherHandler(db)
	getReceiptVouchers := handlers.GetReceiptVouchersHandler(db)
	updateReceiptVoucher := handlers.UpdateReceiptVoucherHandler(db)
	cancelReceiptVoucher := handlers.CancelReceiptVoucherHandler(db)

	mux.HandleFunc("/api/receipt-vouchers", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			getReceiptVouchers(w, r)
		case http.MethodPost:
			createReceiptVoucher(w, r)
		default:
			http.Error(w, "طريقة الطلب غير مدعومة", http.StatusMethodNotAllowed)
		}
	}))

	////////////////////////////////////////////////////////////////////////////////////////////////////////

	// ------------------ Profit Report Route ------------------
	mux.HandleFunc("/api/reports/profit", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
			return
		}
		handlers.GetProfitReportHandler(db)(w, r)
	}))

	/////////////////////////////////////////////////////////////////////////////////////////////////////////

	// ------------------ Sales Report Route ------------------
	mux.HandleFunc("/api/reports/sales", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
			return
		}
		handlers.GetSalesReportHandler(db)(w, r)
	}))

	///////////////////////////////////////////////////////////////////////////////////////////////////////////

	// ------------------ Debts Report Route ------------------
	mux.HandleFunc("/api/reports/debts", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
			return
		}
		handlers.GetDebtReportHandler(db)(w, r)
	}))

	mux.HandleFunc("/api/receipt-vouchers/", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodPut, http.MethodPatch:
			updateReceiptVoucher(w, r)
		case http.MethodDelete:
			cancelReceiptVoucher(w, r)
		default:
			http.Error(w, "طريقة الطلب غير مدعومة", http.StatusMethodNotAllowed)
		}
	}))

	//////////////////////////////////////////////////////////////////////////////////////////////////////

	mux.HandleFunc("/api/warehouse/stock-count", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			handlers.GetWarehouseStockCountHandler(db)(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	mux.HandleFunc("/api/warehouse/stock-count/toggle", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
			return
		}
		handlers.ToggleWarehouseStockCountHandler(db)(w, r)
	}))

	mux.HandleFunc("/api/warehouse/stock-count/reset", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
			return
		}
		handlers.ResetWarehouseStockCountsHandler(db)(w, r)
	}))

	/////////////////////////////////////////////////////////////////////////////////////////////////////////

	// ------------------ User Cashbox Report Route ------------------
	mux.HandleFunc("/api/reports/cashbox", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
			return
		}
		handlers.GetUserCashboxReportHandler(db)(w, r)
	}))

	//////////////////////////////////////////////////////////////////////////////////////////////////////////

	// ------------------ Sales Lists Routes ------------------
	salesListManage := handlers.SalesListManageHandler(db)

	mux.HandleFunc("/api/sales/lists", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodPost:
			handlers.CreateSalesListHandler(db)(w, r)
		case http.MethodPut, http.MethodDelete:
			// التعديل والحذف لقوائم البيع يمران عبر المعالج المخصص (تسوية المخزون + دفتر الزبون)
			salesListManage(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	// GET تفاصيل / PUT تعديل في مكانها / DELETE حذف ناعم مع التسوية: ?id=123
	mux.HandleFunc("/api/sales/lists/manage", requireAuth(salesListManage))

	mux.HandleFunc("/api/sales/lists/", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodPut, http.MethodDelete:
			// /api/sales/lists/123 → نمرر المعرف كـ ?id=123 للمعالج المخصص
			if r.URL.Query().Get("id") == "" {
				id := strings.Trim(strings.TrimPrefix(r.URL.Path, "/api/sales/lists/"), "/")
				q := r.URL.Query()
				q.Set("id", id)
				r.URL.RawQuery = q.Encode()
			}
			salesListManage(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))

	mux.HandleFunc("/api/sales/previous-order", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
			return
		}
		handlers.GetPreviousCustomerOrderHandler(db)(w, r)
	}))

	mux.HandleFunc("/api/sales/history", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
			return
		}
		handlers.GetUnifiedSalesHistoryHandler(db)(w, r)
	}))

	/////////////////////////////////////////////////////////////////////////////////////////////////////////////////

	// ------------------ System Settings Routes ------------------
	mux.HandleFunc("/api/settings", requireAuth(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			handlers.GetSystemSettingsHandler(db)(w, r)
		case http.MethodPut:
			handlers.UpdateSystemSettingsHandler(db)(w, r)
		default:
			http.Error(w, "طريقة غير مسموحة", http.StatusMethodNotAllowed)
		}
	}))
	mux.HandleFunc("/api/settings/setup", requireAuth(handlers.SetupSettings(db)))
	mux.HandleFunc("/api/settings/appearance", requireAuth(handlers.UpdateSystemAppearanceHandler(db)))
	mux.HandleFunc("/api/settings/pick-folder", requireAuth(handlers.PickBackupFolderHandler()))
	mux.HandleFunc("/api/settings/backup-now", requireAuth(handlers.BackupNowHandler(db)))
	mux.HandleFunc("/api/health", handlers.HealthHandler(db))

	return secure(mux)
}
