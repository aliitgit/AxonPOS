package routes

import (
	"casher/config"
	"casher/services"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
)

// This test can only create its own randomly named, empty local database. It
// never accepts a database name, backup file or connection string from a caller.
func TestSecuritySQL(t *testing.T) {
	if os.Getenv("AXON_SECURITY_TEST") != "1" {
		t.Skip("set AXON_SECURITY_TEST=1 on a local SQL test instance")
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	const dsn = "server=127.0.0.1;port=1433;trusted_connection=yes;encrypt=disable;database="
	master, err := sql.Open("sqlserver", dsn+"master")
	must(err)
	defer master.Close()
	var nonce [12]byte
	rand.Read(nonce[:])
	name := fmt.Sprintf("AxonSecurityQA_%x", nonce)
	_, err = master.Exec("CREATE DATABASE [" + name + "]")
	must(err)
	defer func() {
		if _, err := master.Exec("DROP DATABASE [" + name + "]"); err != nil {
			t.Error(err)
		}
	}()
	for k, v := range map[string]string{"DB_SERVER": "127.0.0.1", "DB_PORT": "1433", "DB_NAME": name, "DB_TLS": "compatible", "DB_PASSWORD": "", "DB_PASSWORD_DPAPI": "", "DB_USER": ""} {
		t.Setenv(k, v)
	}
	db, err := config.InitDB(context.Background())
	must(err)
	defer db.Close()
	var target string
	must(db.QueryRow("SELECT DB_NAME()").Scan(&target))
	if target != name {
		t.Fatal("incorrect database")
	}
	exec := func(q string) { t.Helper(); _, err := db.Exec(q); must(err) }
	// Synthetic tables for these handlers only. This is not a production baseline.
	exec(`CREATE TABLE Roles(id int primary key,name nvarchar(50));
 INSERT Roles VALUES(1,'admin'),(2,'user');
 CREATE TABLE Users(id int identity primary key,username nvarchar(50),full_name nvarchar(100),role_id int,password_hash nvarchar(255),is_active bit,is_deleted bit,created_at datetime,image nvarchar(500),default_password nvarchar(255) not null);
 CREATE TABLE Permissions(id int identity primary key,code nvarchar(100) unique,description nvarchar(255));
 INSERT Permissions(code) VALUES('CREATE_SALE'),('VIEW_POS'),('MANAGE_USER_PERMISSIONS');
 CREATE TABLE UserPermissions(user_id int,permission_id int);
 CREATE TABLE Warehouses(id int primary key,is_active bit,is_deleted bit);
 INSERT Warehouses VALUES(1,1,0),(2,1,0);
 CREATE TABLE UserWarehouses(user_id int,warehouse_id int);
 CREATE TABLE AuditLogs(user_id int,action nvarchar(50),table_name nvarchar(50),record_id int,details nvarchar(200),created_at datetime);
 CREATE TABLE item_packagings(id int,item_id int,factor decimal(18,4),sell_price decimal(18,2));
 INSERT item_packagings VALUES(1,1,3,50);
 CREATE TABLE WarehouseStocks(item_id int,warehouse_id int,current_quantity decimal(18,4),updated_at datetime);
 INSERT WarehouseStocks VALUES(1,1,0,NULL);
 CREATE TABLE casherSales(id int identity primary key,invoice_number nvarchar(50),invoice_date date,warehouse_id int,customer_id int,payment_method nvarchar(50),subtotal decimal(18,4),discount_total decimal(18,4),total_amount decimal(18,4),amount_received decimal(18,4),outstanding_amount decimal(18,4),notes nvarchar(255),created_by int,created_at datetime,is_deleted bit);
 CREATE TABLE casherSaleItems(id int identity,sale_id int,item_id int,packaging_id int,quantity decimal(18,4),unit_price decimal(18,4),discount decimal(18,4),line_total decimal(18,4),notes nvarchar(255),is_deleted bit,packaging_factor decimal(18,4));
 CREATE TABLE StockMovements(id int identity,warehouse_id int,item_id int,packaging_id int,movement_type nvarchar(50),quantity_change decimal(18,4),balance_after decimal(18,4),reference_id int,notes nvarchar(255),created_by int,created_at datetime);`)
	exec(`ALTER TABLE Warehouses ADD name nvarchar(100),code nvarchar(50),is_main bit DEFAULT 0;
 CREATE TABLE Customers(id int,name nvarchar(100),phone nvarchar(50),address nvarchar(100),is_permanent bit,is_deleted bit,created_at datetime);
 INSERT Customers VALUES(1,'test',NULL,NULL,0,0,GETDATE());
 CREATE TABLE items(id int,name nvarchar(50),category_id int,supplier_id int,warehouse_id int,is_active bit,is_favorite bit,is_deleted bit,created_at datetime,code nvarchar(50));
 INSERT items VALUES(1,'sample',NULL,NULL,1,1,0,0,GETDATE(),'a'),(2,'private',NULL,NULL,2,1,0,0,GETDATE(),'b');
 ALTER TABLE items ADD notes nvarchar(250);
 ALTER TABLE casherSaleItems ADD unit_cost_at_sale decimal(18,2);
 CREATE TABLE item_codes(id int,item_id int,code_value nvarchar(50),code_type nvarchar(50),packaging_id int);
 CREATE TABLE Categories(id int,name nvarchar(100));
 CREATE TABLE Suppliers(id int,name nvarchar(100));
 CREATE TABLE Units(id int,name nvarchar(100));
 INSERT Units VALUES(1,'piece');
 ALTER TABLE item_packagings ADD tier_level int,unit_id int,qty_per_parent decimal(18,4),purchase_price decimal(18,2),cost_price decimal(18,2),is_default_sale bit,opening_quantity decimal(18,2);`)
	exec("UPDATE item_packagings SET unit_id=1,tier_level=1,purchase_price=47,cost_price=47")
	sqlBatch, err := os.ReadFile("../migrations/sql/002_sessions_and_operations.sql")
	must(err)
	tx, err := db.Begin()
	must(err)
	if _, err = tx.Exec(string(sqlBatch)); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	must(tx.Commit())
	t.Setenv("APPDATA", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	must(services.InitializeAuth())
	ctx := context.Background()
	password := fmt.Sprintf("%x", nonce)
	must(services.BootstrapAdmin(ctx, db, "owner", password))
	if services.BootstrapAdmin(ctx, db, "duplicate", password) == nil {
		t.Fatal("second admin bootstrap")
	}
	h := SetupRoutes(db)
	call := func(method, url, body, token, key string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, url, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		r.Header.Set("Idempotency-Key", key)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	expect := func(w *httptest.ResponseRecorder, status int) {
		t.Helper()
		if w.Code != status {
			t.Fatalf("expected %d received %d", status, w.Code)
		}
	}
	login := func(user string) string {
		t.Helper()
		w := call("POST", "/api/login", fmt.Sprintf(`{"username":"%s","password":"%s"}`, user, password), "", "")
		expect(w, 200)
		if strings.Contains(w.Body.String(), "password") {
			t.Fatal("secret fields returned")
		}
		var resp struct{ Token string }
		must(json.Unmarshal(w.Body.Bytes(), &resp))
		return resp.Token
	}
	admin := login("owner")
	expect(call("DELETE", "/api/users/1", "", admin, ""), 403)
	expect(call("PUT", "/api/users/1", `{"username":"owner","full_name":"QA","role_id":1,"is_active":false}`, admin, ""), 403)
	expect(call("PUT", "/api/user-permissions", `{"userId":1,"role_id":2,"permissions":[]}`, admin, ""), 403)
	expect(call("GET", "/api/me", "", admin, ""), 200)
	expect(call("POST", "/api/users", fmt.Sprintf(`{"username":"cashier","password":"%s","full_name":"Test","role_id":2,"is_active":true,"permissions":["CREATE_SALE","VIEW_POS","MANAGE_USER_PERMISSIONS"]}`, password), admin, ""), 201)
	exec("INSERT UserWarehouses VALUES(2,1)")
	token := login("cashier")
	expect(call("GET", "/api/me", "", token, ""), 200)
	expect(call("GET", "/api/users", "", token, ""), 403)
	expect(call("PUT", "/api/user-permissions", `{"userId":2,"role_id":1,"permissions":[]}`, token, ""), 403)
	expect(call("GET", "/api/customers", "", token, ""), 200)
	expect(call("GET", "/api/items?id=2", "", token, ""), 404)
	items := call("GET", "/api/items", "", token, "")
	expect(items, 200)
	if !strings.Contains(items.Body.String(), "sample") || strings.Contains(items.Body.String(), "private") || strings.Contains(items.Body.String(), `"cost_price":47`) {
		t.Fatal("item scope or prices")
	}
	const body = `{"warehouse_id":1,"subtotal":100,"total_amount":100,"amount_received":100,"items":[{"item_id":1,"packaging_id":1,"quantity":2,"unit_price":50,"line_total":1}]}`
	const id = "ea4c99d3-bfc1-4a90-9ef3-6cdb4a224ea1"
	sale := func(b string) int { return call("POST", "/api/sales", b, token, id).Code }
	if sale(strings.Replace(body, "warehouse_id\":1", "warehouse_id\":2", 1)) != 403 || sale(strings.Replace(body, "price\":50", "price\":20", 1)) != 403 || sale(strings.Replace(body, "amount\":100", "amount\":1", 1)) != 400 {
		t.Fatal("sale safeguards")
	}
	results := make(chan int, 2)
	for range 2 {
		go func() { results <- sale(body) }()
	}
	codes := []int{<-results, <-results}
	slices.Sort(codes)
	if !slices.Equal(codes, []int{200, 409}) {
		t.Fatal(codes)
	}
	var ok float64
	must(db.QueryRow(`SELECT CASE WHEN (SELECT COUNT(*) FROM casherSales)=1 AND (SELECT COUNT(*) FROM StockMovements)=1 AND (SELECT line_total FROM casherSaleItems)=100 AND (SELECT current_quantity FROM WarehouseStocks)=-6 AND (SELECT COUNT(*) FROM AxonOperations)=1 THEN 1 ELSE 0 END`).Scan(&ok))
	if ok != 1 {
		t.Fatal("atomic stock, total or deduplication failure")
	}
	w := call("GET", "/api/sales", "", token, "")
	expect(w, 200)
	if !strings.Contains(w.Body.String(), `"total_amount":100`) {
		t.Fatal("sale not visible")
	}
	exec(`ALTER TABLE casherSales ADD deleted_at datetime,deleted_by int;
 ALTER TABLE casherSaleItems ADD deleted_at datetime;
 INSERT Customers VALUES(2,'customer',NULL,NULL,1,0,GETDATE());
 CREATE TABLE customerAccounts(id int primary key,customer_id int,current_balance decimal(18,4),is_active bit);
 INSERT customerAccounts VALUES(1,2,100,1);
 CREATE TABLE customerLedger(id int identity primary key,account_id int,customer_id int,entry_date date,entry_type nvarchar(50),sale_id int,invoice_number nvarchar(50),debit decimal(18,4),credit decimal(18,4),balance_before decimal(18,4),balance_after decimal(18,4),notes nvarchar(400),created_by int);
 CREATE TABLE receiptVouchers(id int identity primary key,voucher_number nvarchar(50),voucher_date date,voucher_time time,customer_id int,account_id int,ledger_entry_id int,previous_balance decimal(18,4),received_amount decimal(18,4),remaining_balance decimal(18,4),payment_method nvarchar(50),notes nvarchar(400),collected_by int,collected_by_name nvarchar(100),is_cancelled bit,created_at datetime,updated_at datetime,cancelled_at datetime,cancelled_by int,cancel_reason nvarchar(200));`)
	operation := func(method, url, body string, n int) *httptest.ResponseRecorder {
		return call(method, url, body, admin, fmt.Sprintf("12345678-1234-4abc-9abc-%012d", n))
	}
	const voucher = `{"customer_id":2,"received_amount":30,"previous_balance":9999}`
	expect(operation("POST", "/api/receipt-vouchers", voucher, 1), 200)
	expect(operation("POST", "/api/receipt-vouchers", voucher, 1), 409)
	expect(operation("PUT", "/api/receipt-vouchers/1", `{"received_amount":35}`, 2), 200)
	expect(operation("DELETE", "/api/receipt-vouchers/1", `{"reason":"qa"}`, 3), 200)
	must(db.QueryRow("SELECT current_balance FROM customerAccounts WHERE id=1").Scan(&ok))
	if ok != 100 {
		t.Fatal("voucher cancellation balance", ok)
	}
	expect(operation("PUT", "/api/customers/2/opening-balance", `{"previous_balance":50,"target_balance":120}`, 4), 409)
	expect(operation("PUT", "/api/customers/2/opening-balance", `{"previous_balance":100,"target_balance":120}`, 4), 200)
	must(db.QueryRow("SELECT current_balance FROM customerAccounts WHERE id=1").Scan(&ok))
	if ok != 120 {
		t.Fatal("customer balance adjustment", ok)
	}
	const edit = `{"invoice_number":"1","invoice_date":"2026-01-01","payment_method":"cash","warehouse_id":1,"amount_received":50,"items":[{"sale_item_id":1,"item_id":1,"packaging_id":1,"quantity":1,"unit_price":50}]}`
	expect(operation("PUT", "/api/sales/1", edit, 5), 200)
	must(db.QueryRow("SELECT current_quantity FROM WarehouseStocks").Scan(&ok))
	if ok != -3 {
		t.Fatal("updated stock", ok)
	}
	exec("UPDATE StockMovements SET warehouse_id=2")
	w = call("GET", "/api/sales", "", token, "")
	expect(w, 200)
	if strings.Contains(w.Body.String(), `"total_amount":50`) {
		t.Fatal("foreign warehouse visible")
	}
	exec("UPDATE StockMovements SET warehouse_id=1")
	expect(operation("DELETE", "/api/sales/1", "", 6), 200)
	must(db.QueryRow("SELECT current_quantity FROM WarehouseStocks").Scan(&ok))
	if ok != 0 {
		t.Fatal("stock after void", ok)
	}
	expect(operation("POST", "/api/sales/lists", body, 7), 200)
	expect(operation("POST", "/api/sales/lists", body, 7), 409)
	expect(operation("DELETE", "/api/sales/2", "", 8), 404)
	expect(call("PUT", "/api/user-permissions", `{"userId":2,"role_id":2,"permissions":[],"warehouse_ids":[]}`, admin, ""), 200)
	expect(call("GET", "/api/me", "", token, ""), 401)
	token = login("cashier")
	exec("UPDATE Users SET is_active=0 WHERE id=2")
	expect(call("GET", "/api/me", "", token, ""), 401)
	expect(call("POST", "/api/logout", "", admin, ""), 204)
	expect(call("GET", "/api/me", "", admin, ""), 401)
}
