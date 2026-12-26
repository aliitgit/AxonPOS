package routes

import (
	"bytes"
	"casher/handlers"
	"casher/services"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/rs/cors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"testing"
	"time"

	mssql "github.com/microsoft/go-mssqldb"
)

type obj = map[string]any

func uniqueQA() string {
	var b [16]byte
	rand.Read(b[:])
	b[6] = b[6]&15 | 64
	b[8] = b[8]&63 | 128
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
}
func qaCheck(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// Use Windows authentication only for provisioning. All application connections
// execute as a database-only principal on the fixed local QA database.
func qaDatabase(t *testing.T, tag string) *sql.DB {
	const dsn = "server=127.0.0.1;port=1433;trusted_connection=yes;encrypt=disable;database=CasherDB_QA"
	setup, err := sql.Open("sqlserver", dsn)
	qaCheck(t, err)
	t.Cleanup(func() { setup.Close() })
	var target string
	qaCheck(t, setup.QueryRow("SELECT DB_NAME()").Scan(&target))
	if target != "CasherDB_QA" {
		t.Fatal("wrong database")
	}
	_, err = setup.Exec("CREATE USER [" + tag + "] WITHOUT LOGIN")
	qaCheck(t, err)
	t.Cleanup(func() {
		if _, e := setup.Exec("DROP USER [" + tag + "]"); e != nil {
			t.Error(e)
		}
	})
	_, err = setup.Exec("GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::dbo TO [" + tag + "]; DENY INSERT, UPDATE, DELETE ON dbo.schema_migrations TO [" + tag + "]")
	qaCheck(t, err)
	connector, err := mssql.NewConnector(dsn)
	qaCheck(t, err)
	connector.SessionInitSQL = "EXECUTE AS USER = '" + tag + "'; IF DB_NAME() <> 'CasherDB_QA' OR USER_NAME() <> '" + tag + "' THROW 50001, 'Wrong QA context', 1"
	db := sql.OpenDB(connector)
	t.Cleanup(func() { db.Close() })
	var user string
	qaCheck(t, db.QueryRow("SELECT DB_NAME(),USER_NAME()").Scan(&target, &user))
	if target != "CasherDB_QA" || user != tag {
		t.Fatal("wrong context")
	}
	return db
}

type qaClient struct{ base, token string }

func (c qaClient) request(method, path string, body obj, key string) (int, []byte, error) {
	data, err := json.Marshal(body)
	if err != nil {
		return 0, nil, err
	}
	if body == nil {
		data = nil
	}
	req, err := http.NewRequest(method, c.base+"/api/"+path, bytes.NewReader(data))
	if err != nil {
		return 0, nil, err
	}
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", key)
	resp, err := (&http.Client{Timeout: 15 * time.Second}).Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(resp.Body)
	return resp.StatusCode, b, err
}
func (c qaClient) call(t *testing.T, method, path string, body obj, status int) obj {
	t.Helper()
	code, b, err := c.request(method, path, body, uniqueQA())
	qaCheck(t, err)
	if code != status {
		if code < 400 {
			t.Fatalf("%s %s expected %d got %d", method, path, status, code)
		}
		t.Fatalf("%s %s expected %d got %d: %.200s", method, path, status, code, b)
	}
	var out obj
	if code < 300 && len(b) > 0 && b[0] == '{' {
		qaCheck(t, json.Unmarshal(b, &out))
	}
	return out
}
func (c qaClient) login(t *testing.T, user, password string) qaClient {
	out := c.call(t, "POST", "login", obj{"username": user, "password": password}, 200)
	c.token = out["token"].(string)
	return c
}
func qaID(m obj) int { return int(m["id"].(float64)) }

// Opt-in and additive: never clear the ledger or overwrite preexisting rows.
// Each run has a unique tag and retires its own one-time users.
func TestPOSQA(t *testing.T) {
	if os.Getenv("AXON_QA") != "CasherDB_QA" {
		t.Skip("set AXON_QA=CasherDB_QA for synthetic local integration data")
	}
	t.Setenv("APPDATA", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	qaCheck(t, services.InitializeAuth())
	tag := "QA" + uniqueQA()[:8]
	db := qaDatabase(t, tag)
	pass := uniqueQA()
	hash, err := services.HashNewPassword(pass)
	qaCheck(t, err)
	var owner int
	qaCheck(t, db.QueryRow(`INSERT dbo.Users(username,full_name,password_hash,role_id,is_active,is_deleted,default_password,created_at)
 OUTPUT INSERTED.id VALUES(@p1,@p1,@p2,1,1,0,0,GETDATE())`, tag, hash).Scan(&owner))
	retire := func(id int) {
		t.Cleanup(func() {
			_, e := db.Exec("UPDATE Users SET is_active=0,is_deleted=1 WHERE id=@p1; DELETE FROM AxonSessions WHERE user_id=@p1", id)
			if e != nil {
				t.Error(e)
			}
		})
	}
	retire(owner)
	server := httptest.NewServer(SetupRoutes(db))
	t.Cleanup(server.Close)
	guest := qaClient{base: server.URL}
	admin := guest.login(t, tag, pass)
	t.Log("QA run", tag)
	create := func(path string, v obj) int { return qaID(admin.call(t, "POST", path, v, 201)) }
	wh := create("warehouses", obj{"name": "مخزن " + tag, "code": tag, "is_active": true})
	cid := create("customers", obj{"name": "سالم " + tag, "is_permanent": true})
	cust := fmt.Sprintf("customers/%d/", cid)
	packs := []obj{}
	for i, name := range []string{"كرتون", "باكيت", "قطعة"} {
		u := create("units", obj{"name": name + " " + tag})
		packs = append(packs, obj{"unit_id": u, "tier_level": i + 1, "factor": []int{1, 4, 5}[i], "purchase_price": []int{30000, 7500, 1500}[i], "sell_price": []int{40000, 11000, 2500}[i], "is_default_sale": i == 0, "opening_quantity": []int{3, 0, 0}[i], "barcodes": []string{fmt.Sprint(tag, i, "a"), fmt.Sprint(tag, i, "b")}})
	}
	item := obj{"name": "تمر " + tag, "code": tag, "is_active": true, "warehouse_id": wh, "packagings": packs}
	result := admin.call(t, "POST", "items", item, 201)
	iid := int(result["item_id"].(float64))
	var pid int
	qaCheck(t, db.QueryRow("SELECT id FROM item_packagings WHERE item_id=@p1 AND factor=20 AND is_default_sale=1", iid).Scan(&pid))
	stock := func(t *testing.T, want float64) {
		t.Helper()
		var a, b float64
		qaCheck(t, db.QueryRow(`SELECT current_quantity,(SELECT SUM(quantity_change) FROM StockMovements WHERE item_id=@p1) FROM WarehouseStocks WHERE item_id=@p1`, iid).Scan(&a, &b))
		if a != want || b != want {
			t.Fatalf("stock %v movements %v expected %v", a, b, want)
		}
	}
	balance := func(t *testing.T, want float64) {
		t.Helper()
		var a, b, c float64
		qaCheck(t, db.QueryRow(`SELECT current_balance,(SELECT SUM(debit-credit) FROM customerLedger WHERE customer_id=@p1),
 (SELECT TOP 1 balance_after FROM customerLedger WHERE customer_id=@p1 ORDER BY id DESC) FROM customerAccounts WHERE customer_id=@p1`, cid).Scan(&a, &b, &c))
		if a != want || b != want || c != want {
			t.Fatalf("account %v ledger %v last %v expected %v", a, b, c, want)
		}
		stmt := admin.call(t, "GET", cust+"statement", nil, 200)
		var sum float64
		for _, v := range stmt["movements"].([]any) {
			sum += v.(obj)["delta"].(float64)
		}
		if sum != want {
			t.Fatalf("statement %v expected %v", sum, want)
		}
		t.Logf("customer %d SQL/account/statement = %v", cid, want)
	}
	sale := func(q, paid float64) obj {
		return obj{"customer_id": cid, "warehouse_id": wh, "subtotal": 40000 * q, "total_amount": 40000 * q, "amount_received": paid, "items": []obj{{"item_id": iid, "packaging_id": pid, "quantity": q, "unit_price": 40000, "line_total": 1}}}
	}
	voucher := func(amount float64) obj {
		return obj{"customer_id": cid, "received_amount": amount, "previous_balance": 999999}
	}
	stock(t, 60)
	admin.call(t, "PUT", cust+"opening-balance", obj{"previous_balance": 0, "target_balance": 100000}, 200)
	balance(t, 100000)
	inv := admin.call(t, "POST", "sales", sale(1, 60000), 200)
	sid := int(inv["sale_id"].(float64))
	var n int
	qaCheck(t, db.QueryRow(`SELECT COUNT(*) FROM casherSales s JOIN casherSaleItems i ON s.id=i.sale_id JOIN customerLedger l ON l.sale_id=s.id WHERE s.id=@p1 AND s.total_amount=40000 AND i.line_total=40000 AND s.amount_received=60000 AND s.outstanding_amount=0 AND l.credit-l.debit=20000`, sid).Scan(&n))
	if n != 1 {
		t.Fatal("overpayment allocation")
	}
	stock(t, 40)
	balance(t, 80000)
	vid := qaID(admin.call(t, "POST", "receipt-vouchers", voucher(30000), 200))
	balance(t, 50000)
	qaCheck(t, db.QueryRow(`SELECT COUNT(*) FROM receiptVouchers WHERE id=@p1 AND customer_id=@p2 AND previous_balance=80000 AND received_amount=30000 AND remaining_balance=50000`, vid, cid).Scan(&n))
	if n != 1 {
		t.Fatal("voucher")
	}
	t.Run("protect_balance", func(t *testing.T) {
		url := fmt.Sprintf("customers?id=%d", cid)
		admin.call(t, "DELETE", url, nil, 409)
		admin.call(t, "PUT", url, obj{"name": "سالم " + tag, "is_permanent": false}, 409)
		admin.call(t, "PUT", cust+"opening-balance", obj{"previous_balance": 80000, "target_balance": 30000}, 409)
		admin.call(t, "PUT", cust+"opening-balance", obj{"target_balance": 1e15}, 400)
		balance(t, 50000)
	})
	t.Run("reports", func(t *testing.T) {
		suffix := fmt.Sprintf("?customer_id=%d&user_id=%d&all_time=1&from=%s&to=%s", cid, owner, time.Now().Format("2006-01-02"), time.Now().Format("2006-01-02"))
		for _, path := range []string{"reports/sales", "reports/profit", "reports/cashbox", "reports/debts"} {
			data := admin.call(t, "GET", path+suffix, nil, 200)
			t.Log(path, data["summary"])
			for key, want := range map[string]map[string]float64{
				"reports/debts":   {"total_debt": 50000, "total_received": 90000, "total_orders": 40000},
				"reports/profit":  {"net_profit": 10000, "total_cost": 30000},
				"reports/sales":   {"total_sales": 40000, "total_received": 60000},
				"reports/cashbox": {"sales_cash_in": 60000, "vouchers_cash_in": 30000, "total_cash_in": 90000},
			}[path] {
				if data["summary"].(obj)[key] != want {
					t.Error(path, key, want)
				}
			}
		}
	})
	if os.Getenv("AXON_QA_UI") == "1" {
		t.Run("electron", func(t *testing.T) {
			previous := handlers.SchemaVersion
			defer func() { handlers.SchemaVersion = previous }()
			qaCheck(t, db.QueryRow("SELECT MAX(version) FROM dbo.schema_migrations").Scan(&handlers.SchemaVersion))
			grants := []string{"VIEW_POS", "ADD_ITEMS"}
			admin.call(t, "POST", "users", obj{"username": tag + "desk", "password": pass, "full_name": "اختبار الواجهة", "role_id": 2, "is_active": true, "permissions": grants}, 201)
			var desk int
			qaCheck(t, db.QueryRow("SELECT id FROM Users WHERE username=@p1", tag+"desk").Scan(&desk))
			retire(desk)
			admin.call(t, "PUT", "user-permissions", obj{"userId": desk, "role_id": 2, "permissions": grants, "warehouse_ids": []int{wh}}, 200)
			nonce := uniqueQA()
			middleware := cors.New(cors.Options{AllowedOrigins: []string{"null"}, AllowedMethods: []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"}, AllowedHeaders: []string{"Content-Type", "Authorization", "Idempotency-Key", "X-Axon-Client"}})
			ui := httptest.NewServer(LocalOnly(middleware.Handler(SetupRoutes(db)), true, nonce))
			defer ui.Close()
			cmd := exec.Command("node", "tests/setup.electron.cjs")
			cmd.Dir = "../../Frontend"
			cmd.Env = append(os.Environ(), "AXON_LIVE_URL="+ui.URL, "AXON_LIVE_NONCE="+nonce, "AXON_LIVE_USER="+tag, "AXON_LIVE_PASS="+pass, fmt.Sprintf("AXON_LIVE_CID=%d", cid))
			data, e := cmd.CombinedOutput()
			t.Log(string(data))
			qaCheck(t, e)
			for _, table := range []string{"Categories", "Suppliers", "Units", "Warehouses", "Customers"} {
				var count int
				qaCheck(t, db.QueryRow("SELECT COUNT(*) FROM "+table+" WHERE name=@p1", "واجهة "+tag).Scan(&count))
				if count != 1 {
					t.Error(table, count)
				}
			}
		})
	}
	lastMovement := func(t *testing.T) obj {
		t.Helper()
		rows := admin.call(t, "GET", cust+"statement", nil, 200)["movements"].([]any)
		return rows[len(rows)-1].(obj)
	}
	t.Run("voucher_edit_cancel", func(t *testing.T) {
		id := qaID(admin.call(t, "POST", "receipt-vouchers", voucher(50000), 200))
		balance(t, 0)
		path := fmt.Sprintf("receipt-vouchers/%d", id)
		admin.call(t, "PUT", path, obj{"received_amount": 60000}, 200)
		balance(t, -10000)
		if row := lastMovement(t); row["voucherChange"] != true || row["delta"] != -10000.0 {
			t.Error("missing voucher payment adjustment")
		}
		admin.call(t, "DELETE", path, obj{"reason": tag}, 200)
		balance(t, 50000)
		if row := lastMovement(t); row["voucherChange"] != true || row["delta"] != 60000.0 {
			t.Error("missing voucher cancellation")
		}
	})

	t.Run("partial_credit_edit_delete", func(t *testing.T) {
		b := sale(0.5, 5000)
		b["payment_method"] = "visa"
		b["discount_total"] = 1000
		b["total_amount"] = 19000
		s := admin.call(t, "POST", "sales", b, 200)
		stock(t, 30)
		balance(t, 64000)
		invoiceKey := lastMovement(t)["id"]
		checkInvoice := func(total, paid float64) {
			t.Helper()
			row := lastMovement(t)
			amounts, ok := row["finalInvoice"].(obj)
			if !ok || row["invoiceKey"] != invoiceKey || amounts["total"] != total || amounts["paid"] != paid {
				t.Errorf("invoice %v totals = %v, expected %v/%v", invoiceKey, amounts, total, paid)
			}
		}
		checkInvoice(19000, 5000)
		path := fmt.Sprintf("sales/%.0f", s["sale_id"])
		var id int
		qaCheck(t, db.QueryRow("SELECT id FROM casherSaleItems WHERE sale_id=@p1", s["sale_id"]).Scan(&id))
		b = sale(0.25, 0)
		b["invoice_number"] = s["invoice_no"]
		b["invoice_date"] = time.Now().Format("2006-01-02")
		b["items"].([]obj)[0]["sale_item_id"] = id
		admin.call(t, "PUT", path, b, 200)
		stock(t, 35)
		balance(t, 60000)
		checkInvoice(10000, 0)
		admin.call(t, "DELETE", path, nil, 200)
		checkInvoice(0, 0)
		stock(t, 40)
		balance(t, 50000)
	})
	t.Run("duplicate_retry", func(t *testing.T) {
		key := uniqueQA()
		b := sale(1, 40000)
		b["payment_method"] = "network"
		codes := make(chan int, 2)
		for range 2 {
			go func() { code, _, _ := admin.request("POST", "sales", b, key); codes <- code }()
		}
		x, y := <-codes, <-codes
		if !(x == 200 && y == 409 || x == 409 && y == 200) {
			t.Fatal(x, y)
		}
		stock(t, 20)
		balance(t, 50000)
	})
	t.Run("simultaneous", func(t *testing.T) {
		for _, path := range []string{"sales", "receipt-vouchers"} {
			codes := make(chan int, 2)
			for i := range 2 {
				go func() {
					b := sale(1, 0)
					if path == "receipt-vouchers" {
						b = voucher(float64((i + 1) * 10000))
					}
					code, _, _ := admin.request("POST", path, b, uniqueQA())
					codes <- code
				}()
			}
			x, y := <-codes, <-codes
			if x != 200 || y != 200 {
				t.Fatal(path, x, y)
			}
		}
		stock(t, -20)
		balance(t, 100000)
	})
	t.Run("stock_count", func(t *testing.T) {
		admin.call(t, "POST", "warehouse/stock-count/toggle", obj{"warehouse_id": wh, "item_id": iid, "is_counted": true, "counted_quantity": 1.5}, 200)
		admin.call(t, "GET", fmt.Sprintf("warehouse/stock-count?warehouse_id=%d&count_status=counted", wh), nil, 200)
		qaCheck(t, db.QueryRow("SELECT COUNT(*) FROM WarehouseStockCounts WHERE item_id=@p1 AND system_quantity=-20 AND variance_quantity=21.5", iid).Scan(&n))
		if n != 1 {
			t.Error("stock count")
		}
		stock(t, -20)
		admin.call(t, "POST", "warehouse/stock-count/reset", obj{"warehouse_id": wh, "item_ids": []int{iid}}, 200)
	})
	t.Run("date_filters", func(t *testing.T) {
		for _, path := range []string{"reports/sales", "reports/cashbox", "reports/debts", "reports/profit", "receipt-vouchers"} {
			admin.call(t, "GET", path+"?from=2026-02-30", nil, 400)
			admin.call(t, "GET", path+"?from=2026-02-01&to=2026-01-01", nil, 400)
		}
	})
	t.Run("bad_inputs", func(t *testing.T) {
		for _, path := range []string{"categories", "units", "customers", "suppliers", "warehouses"} {
			t.Run(path, func(t *testing.T) {
				admin.call(t, "POST", path, obj{"name": "  "}, 400)
				admin.call(t, "POST", path, obj{"name": fmt.Sprintf("%0300d", 1)}, 400)
			})
		}
		for k, v := range map[string]any{"invoice_date": "2026-02-30", "total_amount": 2, "amount_received": -1, "payment_method": "unknown"} {
			t.Run(k, func(t *testing.T) { b := sale(1, 40000); b[k] = v; admin.call(t, "POST", "sales", b, 400) })
		}
		t.Run("voucher_date", func(t *testing.T) {
			b := voucher(123)
			b["voucher_date"] = "2026-02-30"
			admin.call(t, "POST", "receipt-vouchers", b, 400)
		})
		t.Run("bad_ref", func(t *testing.T) {
			b := sale(1, 40000)
			b["items"].([]obj)[0]["packaging_id"] = 2147483646
			admin.call(t, "POST", "sales", b, 400)
		})
		t.Run("duplicate_codes", func(t *testing.T) {
			admin.call(t, "POST", "items", item, 400)
			item["code"] = tag + "other"
			admin.call(t, "POST", "items", item, 400)
			item["code"] = tag
		})
	})
	t.Run("permissions", func(t *testing.T) {
		account := func(name string, perms []string) obj {
			return obj{"username": tag + name, "full_name": tag + name, "password": pass, "is_active": true, "role_id": 2, "permissions": perms}
		}
		for _, role := range []struct {
			name  string
			perms []string
			path  string
		}{{"cash", []string{"VIEW_POS", "CREATE_SALE"}, "sales"}, {"stock", []string{"STOCK_COUNT"}, fmt.Sprintf("warehouse/stock-count?warehouse_id=%d", wh)}, {"accounts", []string{"VIEW_REPORTS", "CREATE_VOUCHER"}, "reports/debts"}, {"limited", []string{}, "me"}} {
			t.Run(role.name, func(t *testing.T) {
				body := account(role.name, role.perms)
				admin.call(t, "POST", "users", body, 201)
				var id int
				qaCheck(t, db.QueryRow("SELECT id FROM Users WHERE username=@p1", tag+role.name).Scan(&id))
				retire(id)
				scope := obj{"userId": id, "role_id": 2, "permissions": role.perms, "warehouse_ids": []int{wh}}
				admin.call(t, "PUT", "user-permissions", scope, 200)
				user := guest.login(t, tag+role.name, pass)
				user.call(t, "GET", role.path, nil, 200)
				user.call(t, "PUT", "settings/setup", obj{}, 403)
				user.call(t, "GET", "reports/profit", nil, 403)
				user.call(t, "DELETE", fmt.Sprintf("users/%d", owner), nil, 403)
				elevate := account("rogue", nil)
				elevate["role_id"] = 1
				user.call(t, "POST", "users", elevate, 403)
				user.call(t, "PUT", fmt.Sprintf("users/%d", owner), elevate, 403)
				user.call(t, "PUT", "user-permissions", scope, 403)
				if role.name == "cash" {
					b := sale(1, 1)
					b["items"].([]obj)[0]["unit_price"] = 1
					user.call(t, "POST", "sales", b, 403)
				}
				scope["permissions"] = []string{}
				admin.call(t, "PUT", "user-permissions", scope, 200)
				user.call(t, "GET", "me", nil, 401)
				user = guest.login(t, tag+role.name, pass)
				body["is_active"] = false
				delete(body, "permissions")
				delete(body, "password")
				admin.call(t, "PUT", fmt.Sprintf("users/%d", id), body, 200)
				user.call(t, "GET", "me", nil, 401)
			})
		}
		admin.call(t, "DELETE", fmt.Sprintf("users/%d", owner), nil, 403)
		admin.call(t, "PUT", "user-permissions", obj{"userId": owner, "role_id": 2, "permissions": []string{}}, 403)
	})

	t.Run("list_edit_cancel", func(t *testing.T) {
		b := sale(0.5, 10000)
		b["payment_method"] = "partial"
		out := admin.call(t, "POST", "sales/lists", b, 200)
		path := fmt.Sprintf("sales/lists/manage?id=%.0f", out["sale_id"])
		stock(t, -30)
		balance(t, 110000)
		admin.call(t, "GET", path, nil, 200)
		b["amount_received"] = 20000
		b["payment_method"] = "cash"
		b["invoice_date"] = time.Now().Format("2006-01-02")
		admin.call(t, "PUT", path, b, 200)
		stock(t, -30)
		balance(t, 100000)
		admin.call(t, "DELETE", path, nil, 200)
		stock(t, -20)
		balance(t, 100000)
	})
	t.Run("paid_cash_change", func(t *testing.T) {
		b := sale(1, 50000)
		delete(b, "customer_id")
		out := admin.call(t, "POST", "sales", b, 200)
		qaCheck(t, db.QueryRow("SELECT COUNT(*) FROM casherSales WHERE id=@p1 AND amount_received=40000", out["sale_id"]).Scan(&n))
		if n != 1 {
			t.Error("cash change")
		}
		admin.call(t, "DELETE", fmt.Sprintf("sales/%.0f", out["sale_id"]), nil, 200)
		stock(t, -20)
	})
	t.Run("decimal_sale_rollback", func(t *testing.T) {
		b := sale(0.00001, 0)
		admin.call(t, "POST", "sales", b, 400)
		b = sale(0.1234, 0)
		b["subtotal"] = 1.5239
		b["total_amount"] = 1.5239
		b["items"].([]obj)[0]["unit_price"] = 12.349
		out := admin.call(t, "POST", "sales", b, 200)
		stock(t, -22.468)
		qaCheck(t, db.QueryRow("SELECT COUNT(*) FROM customerAccounts WHERE customer_id=@p1 AND current_balance=100001.5239", cid).Scan(&n))
		if n != 1 {
			t.Error("decimal balance")
		}
		admin.call(t, "DELETE", fmt.Sprintf("sales/%.0f", out["sale_id"]), nil, 200)
		stock(t, -20)
		balance(t, 100000)
	})
	t.Run("stock_adjustment_history", func(t *testing.T) {
		path := fmt.Sprintf("items?id=%d", iid)
		for i, p := range packs {
			var id int
			qaCheck(t, db.QueryRow("SELECT id FROM item_packagings WHERE item_id=@p1 AND tier_level=@p2", iid, i+1).Scan(&id))
			p["id"] = id
		}
		for i := range packs {
			for _, side := range []string{"a", "b"} {
				p := admin.call(t, "GET", fmt.Sprintf("items/barcode?barcode=%s%d%s", tag, i, side), nil, 200)
				if p["packaging"].(obj)["sell_price"] != []float64{40000, 11000, 2500}[i] {
					t.Fatal("wrong price")
				}
			}
		}
		packs[0]["purchase_price"] = 31000
		packs[0]["sell_price"] = 42000
		item["set_stock"] = obj{"packaging_id": pid, "quantity": 1.25}
		item["notes"] = "ملاحظات " + tag
		admin.call(t, "PUT", path, item, 200)
		stock(t, 25)
		result := admin.call(t, "GET", path, nil, 200)
		if result["item"].(obj)["notes"] != item["notes"] {
			t.Error("lost item notes")
		}
		qaCheck(t, db.QueryRow("SELECT COUNT(*) FROM casherSaleItems WHERE sale_id=@p1 AND unit_price=40000 AND line_total=40000", sid).Scan(&n))
		if n != 1 {
			t.Error("historical price")
		}
		report := admin.call(t, "GET", fmt.Sprintf("reports/profit?customer_id=%d&user_id=%d", cid, owner), nil, 200)
		if got := report["summary"].(obj)["total_cost"]; got != float64(120000) {
			t.Errorf("historical cost %v want 120000", got)
		}
		delete(item, "set_stock")
	})
	t.Run("inactive", func(t *testing.T) {
		item["is_active"] = false
		admin.call(t, "PUT", fmt.Sprintf("items?id=%d", iid), item, 200)
		admin.call(t, "POST", "sales", sale(1, 40000), 400)
	})
	t.Run("item_variants", func(t *testing.T) {
		for levels := 1; levels <= 2; levels++ {
			body := obj{"name": fmt.Sprint("قهوة ", tag, levels), "warehouse_id": wh, "is_active": true, "code": fmt.Sprint("C", tag, levels)}
			var pp []obj
			for i := range levels {
				pp = append(pp, obj{"tier_level": i + 1, "unit_id": packs[i]["unit_id"], "factor": i + 1, "sell_price": 100, "is_default_sale": i == 0})
			}
			body["packagings"] = pp
			out := admin.call(t, "POST", "items", body, 201)
			path := fmt.Sprintf("items?id=%.0f", out["item_id"])
			admin.call(t, "GET", path, nil, 200)
			admin.call(t, "DELETE", path, nil, 200)
			admin.call(t, "GET", path, nil, 404)
		}
	})
	t.Run("references", func(t *testing.T) {
		for _, path := range []string{"categories", "units", "customers", "suppliers", "warehouses"} {
			t.Run(path, func(t *testing.T) {
				body := obj{"name": "عربي Test & " + tag, "is_active": true}
				id := qaID(admin.call(t, "POST", path, body, 201))
				url := fmt.Sprintf("%s?id=%d", path, id)
				body["name"] = "  "
				admin.call(t, "PUT", url, body, 400)
				body["name"] = "معدل " + tag
				admin.call(t, "PUT", url, body, 200)
				admin.call(t, "DELETE", url, nil, 200)
				admin.call(t, "PUT", url, body, 404)
			})
		}
	})

	t.Run("concurrent_balance_compare", func(t *testing.T) {
		url := cust + "opening-balance"
		results := make(chan int, 2)
		for i := range 2 {
			go func() {
				code, _, _ := admin.request("PUT", url, obj{"previous_balance": 100000, "target_balance": 100001 + i}, uniqueQA())
				results <- code
			}()
		}
		a, b := <-results, <-results
		if !(a == 200 && b == 409 || a == 409 && b == 200) {
			t.Fatal(a, b)
		}
		var after float64
		qaCheck(t, db.QueryRow("SELECT current_balance FROM customerAccounts WHERE customer_id=@p1", cid).Scan(&after))
		if after != 100001 && after != 100002 {
			t.Fatal(after)
		}
		admin.call(t, "PUT", url, obj{"previous_balance": after, "target_balance": 100000}, 200)
		balance(t, 100000)
	})
	t.Run("session_reconnect", func(t *testing.T) {
		// Closing a separate application pool affects only this disposable API instance.
		closed, err := sql.Open("sqlserver", "server=127.0.0.1;port=1433;trusted_connection=yes;encrypt=disable;database=CasherDB_QA")
		qaCheck(t, err)
		qaCheck(t, closed.Close())
		offline := httptest.NewServer(SetupRoutes(closed))
		defer offline.Close()
		disconnected := qaClient{base: offline.URL, token: admin.token}
		disconnected.call(t, "GET", "me", nil, 503)
		restarted := httptest.NewServer(SetupRoutes(db))
		defer restarted.Close()
		connected := qaClient{base: restarted.URL, token: admin.token}
		connected.call(t, "GET", "me", nil, 200)
		balance(t, 100000)
	})

	t.Run("password", func(t *testing.T) {
		fresh := uniqueQA()
		admin.call(t, "PUT", "me/password", obj{"current_password": "incorrect", "new_password": fresh}, 403)
		admin.call(t, "PUT", "me/password", obj{"current_password": pass, "new_password": fresh, "id": owner + 1}, 400)
		admin.call(t, "PUT", "me/password", obj{"current_password": pass, "new_password": fresh}, 200)
		admin.call(t, "GET", "me", nil, 401)
		guest.call(t, "POST", "login", obj{"username": tag, "password": pass}, 401)
		admin = guest.login(t, tag, fresh)
		admin.call(t, "POST", "logout", nil, 204)
		admin.call(t, "GET", "me", nil, 401)
	})
}
