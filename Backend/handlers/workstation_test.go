package handlers

import (
	"casher/config"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"
)

func TestSetupDatabaseAccess(t *testing.T) {
	t.Setenv("DB_NAME", "")
	if err := os.Unsetenv("DB_NAME"); err != nil {
		t.Fatal(err)
	}
	if config.ConnectionInfo()["database"] != "CasherDB" || setupAccessProblem("CasherDB", 1) != "" {
		t.Fatal("default installation without an environment file was blocked")
	}
	for _, tc := range []struct {
		configured, actual string
		owner              int
		want               string
	}{
		{"", "CasherDB", 1, ""},
		{"  ", "CasherDB", 1, ""},
		{"", "CasherDB", 0, "db_owner"},
		{"", "OtherDB", 1, "لا تطابق"},
		{"Branch", "Branch", 1, ""},
		{"Branch", "CasherDB", 1, "لا تطابق"},
		{"Branch", "Branch", 0, "db_owner"},
	} {
		t.Setenv("DB_NAME", tc.configured)
		got := setupAccessProblem(tc.actual, tc.owner)
		if (tc.want == "" && got != "") || !strings.Contains(got, tc.want) {
			t.Errorf("configured %q actual %q owner %d: %q", tc.configured, tc.actual, tc.owner, got)
		}
	}
}

func TestRejectBadWorkstationCommand(t *testing.T) {
	for _, input := range []string{`{}`, `{"id":1,"action":"reset"}`, `{"id":1,"action":"provision","role_id":1}`} {
		var response struct{ Error string }
		if json.Unmarshal(WorkstationCommand(context.Background(), nil, []byte(input)), &response) != nil || response.Error == "" {
			t.Fatal("unrecognized input accepted")
		}
	}
}

// Requires an explicitly named, disposable local clone of CasherDB_Empty.
// The fixture is consumed once and never reset or dropped by the test.
func TestWorkstationFreshSQL(t *testing.T) {
	target := os.Getenv("AXON_FRESH_QA")
	if target == "" {
		t.Skip("requires disposable QA clone")
	}
	if !regexp.MustCompile(`^AxonFreshQA[a-zA-Z0-9]{8,40}$`).MatchString(target) || os.Getenv("DB_NAME") != target || os.Getenv("DB_SERVER") != "127.0.0.1" {
		t.Fatal("unsafe QA target")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	db, err := config.InitDB(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var actual string
	var n int
	if err := db.QueryRowContext(ctx, `SELECT DB_NAME(), (SELECT COUNT(*) FROM Users)+(SELECT COUNT(*) FROM Customers)+(SELECT COUNT(*) FROM Warehouses)+(SELECT COUNT(*) FROM SystemSettings)+(SELECT COUNT(*) FROM casherSales)+(SELECT COUNT(*) FROM Items)`).Scan(&actual, &n); err != nil || n != 0 || actual != target {
		t.Fatal("fixture is not empty", err)
	}
	state, err := inspectSetup(ctx, db)
	if err != nil || !state.Allowed || !state.Admin || !state.Project || !state.Warehouse || !state.Cash {
		t.Fatalf("initial state %+v %v", state, err)
	}
	t.Setenv("DB_NAME", "")
	denied, err := inspectSetup(ctx, db)
	if err != nil || denied.Allowed || denied.Ready {
		t.Fatal("non-default database accepted without a matching configuration")
	}
	t.Setenv("DB_NAME", target)
	var r workstationRequest
	if err := json.Unmarshal([]byte(`{"id":1,"action":"provision","admin":{"fullName":"QA Admin","username":"qa_first"},"identity":{"project_name":"QA","font_family":"Cairo, Tahoma, sans-serif","font_size":"14px","theme_color":"#2563eb"},"warehouse":"QA main"}`), &r); err != nil {
		t.Fatal(err)
	}
	if provision(ctx, db, r, state) == nil {
		t.Fatal("accepted empty password")
	}
	var secret [20]byte
	if _, err := rand.Read(secret[:]); err != nil {
		t.Fatal(err)
	}
	r.Admin.Password = hex.EncodeToString(secret[:])
	// Cancellation must not consume first-run eligibility.
	canceled, cancelNow := context.WithCancel(ctx)
	cancelNow()
	if provision(canceled, db, r, state) == nil {
		t.Fatal("committed after cancellation")
	}
	results := make(chan error, 2)
	for i := 0; i < 2; i++ {
		go func() { results <- provision(ctx, db, r, state) }()
	}
	first, second := <-results, <-results
	if (first == nil) == (second == nil) {
		t.Fatal("expected one winner", first, second)
	}
	if err := provision(ctx, db, r, state); err == nil {
		t.Fatal("stale retry accepted")
	}
	ready, err := inspectSetup(ctx, db)
	if err != nil || !ready.Ready || ready.Allowed {
		t.Fatal(ready, err)
	}
	var admins, settings, stores, cash, trades int
	err = db.QueryRowContext(ctx, `SELECT (SELECT COUNT(*) FROM Users WHERE default_password=0 AND role_id=1),
    (SELECT COUNT(*) FROM SystemSettings),(SELECT COUNT(*) FROM Warehouses WHERE is_main=1),
    (SELECT COUNT(*) FROM Customers WHERE is_permanent=0),
    (SELECT COUNT(*) FROM Items)+(SELECT COUNT(*) FROM casherSales)+(SELECT COUNT(*) FROM customerAccounts)+(SELECT COUNT(*) FROM UserPermissions)+(SELECT COUNT(*) FROM UserWarehouses)`).Scan(&admins, &settings, &stores, &cash, &trades)
	if err != nil || admins != 1 || settings != 1 || stores != 1 || cash != 1 || trades != 0 {
		t.Fatal(admins, settings, stores, cash, trades, err)
	}
}
