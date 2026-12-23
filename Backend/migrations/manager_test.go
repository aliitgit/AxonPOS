package migrations

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	mssql "github.com/microsoft/go-mssqldb"
)

func TestFiles(t *testing.T) {
	list, err := load(scripts)
	if err != nil || len(list) != Version() {
		t.Fatal(err)
	}
	if list[0].checksum != "d70f5367d6edd41315860b8846bde39aa5f5f9a2e7fdfdf8cb0292b5c57fe5ed" {
		t.Fatal("baseline changed")
	}
	for _, name := range []string{"001_duplicate.sql", "003_gap.sql", "002No.sql", "002_bad.txt"} {
		fsys := fstest.MapFS{"sql/001_initial_baseline.sql": {Data: []byte("SELECT 1")}, "sql/" + name: {Data: []byte("SELECT 2")}}
		if _, err = load(fsys); err == nil {
			t.Fatal(name)
		}
	}
	for _, batch := range []string{"", "SELECT 1\r\n GO 2", "DROP TABLE x", "Truncate TABLE x", "COMMIT TRAN", "begin transaction", "DELETE FROM x"} {
		if _, err = load(fstest.MapFS{"sql/001_initial_baseline.sql": {Data: []byte(batch)}}); err == nil {
			t.Fatal(batch)
		}
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// The only writable database is a uniquely named restore, never a database supplied by the caller.
func TestSQLServer(t *testing.T) {
	bak := os.Getenv("AXON_TEST_RESTORE")
	if bak == "" {
		t.Skip("set AXON_TEST_RESTORE to a trusted local CasherDB test backup")
	}
	if !filepath.IsAbs(bak) || !strings.HasSuffix(bak, ".bak") {
		t.Fatal("absolute backup path required")
	}
	const dsn = "server=127.0.0.1;port=1433;trusted_connection=yes;encrypt=disable;database="
	master, err := sql.Open("sqlserver", dsn+"master")
	must(t, err)
	defer master.Close()
	var nonce [8]byte
	_, err = rand.Read(nonce[:])
	must(t, err)
	name := fmt.Sprintf("AxonMigrationQA_%x", nonce)
	var folder string
	must(t, master.QueryRow("SELECT CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultDataPath'))").Scan(&folder))
	base := filepath.Join(folder, name)
	_, err = master.Exec("IF DB_ID(@p1) IS NOT NULL THROW 51000,'collision',1; RESTORE DATABASE ["+name+"] FROM DISK=@p2 WITH MOVE 'CasherDB' TO @p3,MOVE 'CasherDB_log' TO @p4,RECOVERY", name, bak, base+".mdf", base+".ldf")
	must(t, err)
	defer func() {
		_, e := master.Exec("IF EXISTS(SELECT 1 FROM sys.master_files WHERE database_id=DB_ID(@p1) AND file_id=1 AND physical_name=@p2) DROP DATABASE ["+name+"]", name, base+".mdf")
		if e != nil {
			t.Error(e)
		}
	}()
	db, err := sql.Open("sqlserver", dsn+name)
	must(t, err)
	defer db.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	exec := func(batch string) { t.Helper(); _, err := db.ExecContext(ctx, batch); must(t, err) }
	scalar := func(q string) int { t.Helper(); var v int; must(t, db.QueryRowContext(ctx, q).Scan(&v)); return v }
	snapshot := func() string {
		var out string
		for _, table := range []string{"items", "casherSales", "casherSaleItems", "customerAccounts", "customerLedger", "WarehouseStocks", "receiptVouchers"} {
			var s string
			must(t, db.QueryRowContext(ctx, "SELECT CONCAT(COUNT(*),':',CHECKSUM_AGG(BINARY_CHECKSUM(*))) FROM dbo."+table).Scan(&s))
			out += s + ";"
		}
		return out
	}
	before := snapshot()
	list, err := load(scripts)
	must(t, err)
	list = list[:1:1]
	var backups atomic.Int32
	opt := Options{AppVersion: "qa", Allow: true, Report: func(p Progress) {
		if p.Status == "backup" {
			backups.Add(1)
		}
	}}
	const count = "SELECT COUNT(*) FROM dbo.schema_migrations"
	const absent = "SELECT IIF(OBJECT_ID('dbo.schema_migrations') IS NULL,1,0)"
	if scalar(absent) != 1 {
		t.Fatal("fixture must predate migrations")
	}

	exec("CREATE USER axon_qa_reader WITHOUT LOGIN;")
	connector, err := mssql.NewConnector(dsn + name)
	must(t, err)
	connector.SessionInitSQL = "EXECUTE AS USER='axon_qa_reader'"
	reader := sql.OpenDB(connector)
	defer reader.Close()
	if err = run(ctx, reader, opt, list); err == nil || scalar(absent) != 1 {
		t.Fatal("insufficient privilege accepted")
	}
	exec("DISABLE TRIGGER dbo.TR_customerLedger_AppendOnly ON dbo.customerLedger")
	if err = run(ctx, db, opt, list); err == nil || scalar(absent) != 1 {
		t.Fatal("invalid baseline accepted")
	}
	exec("ENABLE TRIGGER dbo.TR_customerLedger_AppendOnly ON dbo.customerLedger")
	bad := opt
	bad.BackupDir = filepath.Join(folder, name+"_missing")
	if err = run(ctx, db, bad, list); err == nil || scalar(absent) != 1 {
		t.Fatal("backup failure did not block migration")
	}
	exec(createHistory)
	if scalar(count) != 0 {
		t.Fatal("expected empty history")
	}
	exec("GRANT SELECT, VIEW DEFINITION ON OBJECT::dbo.schema_migrations TO axon_qa_reader")
	waiter := make(chan error, 1)
	waiting := make(chan struct{}, 1)
	go func() {
		waiter <- run(ctx, reader, Options{AppVersion: "qa", Report: func(p Progress) {
			if p.Status == "waiting-for-admin" {
				waiting <- struct{}{}
			}
		}}, list)
	}()
	select {
	case <-waiting:
	case err := <-waiter:
		t.Fatalf("reader failed: %v", err)
	case <-time.After(5 * time.Second):
		t.Fatal("reader did not wait")
	}

	first, err := db.Conn(ctx)
	must(t, err)
	defer first.Close()
	must(t, acquire(ctx, first, 500))
	second, err := db.Conn(ctx)
	must(t, err)
	if err = acquire(ctx, second, 100); !errors.Is(err, problem("failed", "timeout")) {
		t.Fatalf("timeout: %v", err)
	}
	second.Close()
	backups.Store(0)
	done := make(chan error, 2)
	for i := 0; i < 2; i++ {
		go func() { done <- run(ctx, db, opt, list) }()
	}
	time.Sleep(200 * time.Millisecond)
	must(t, release(first))
	must(t, <-done)
	must(t, <-done)
	must(t, <-waiter)
	must(t, run(ctx, db, opt, list))
	if backups.Load() != 1 || scalar(count) != 1 {
		t.Fatal("concurrent or repeated execution")
	}
	add := func(query string) {
		v := len(list) + 1
		list = append(list, migration{v, fmt.Sprintf("%03d_test.sql", v), fmt.Sprintf("%x", sha256.Sum256([]byte(query))), query})
	}
	add("CREATE TABLE dbo.axon_qa_probe(id int primary key)")
	add("INSERT dbo.axon_qa_probe VALUES(1)")
	add("INSERT dbo.axon_qa_probe VALUES(2); THROW 51010,'forced rollback',1;")
	add("INSERT dbo.axon_qa_probe VALUES(3)")
	if err = run(ctx, db, opt, list); err == nil || scalar(count) != 3 || scalar("SELECT COUNT(*) FROM dbo.axon_qa_probe") != 1 {
		t.Fatalf("failed rollback: %v", err)
	}
	if err = run(ctx, db, opt, list[:1]); !errors.Is(err, problem("incompatible", "newer")) {
		t.Fatal(err)
	}
	changed := append([]migration(nil), list...)
	changed[0].checksum = strings.Repeat("0", 64)
	if err = run(ctx, db, opt, changed); !errors.Is(err, problem("incompatible", "checksum")) {
		t.Fatal(err)
	}
	cancelCtx, interrupt := context.WithCancel(ctx)
	cancellation := opt
	cancellation.Report = func(p Progress) {
		if p.Status == "migrating" {
			time.AfterFunc(150*time.Millisecond, interrupt)
		}
	}
	interrupted := append([]migration(nil), list[:4]...)
	interrupted[3].batch = "INSERT dbo.axon_qa_probe VALUES(4); WAITFOR DELAY '00:00:08';"
	err = run(cancelCtx, db, cancellation, interrupted)
	interrupt()
	if err == nil || scalar(count) != 3 || scalar("SELECT COUNT(*) FROM dbo.axon_qa_probe") != 1 {
		t.Fatalf("cancelled migration committed: %v", err)
	}
	must(t, acquire(ctx, first, 2000))
	must(t, release(first))
	// Validate an actual gap in persisted versions on the disposable clone.
	exec("UPDATE dbo.schema_migrations SET version=5 WHERE version=3")
	if err = run(ctx, db, opt, list); !errors.Is(err, problem("incompatible", "checksum")) {
		t.Fatal(err)
	}
	if snapshot() != before {
		t.Fatal("business data changed")
	}
	exec("ALTER TABLE dbo.schema_migrations ADD unexpected int NULL")
	if err = run(ctx, db, opt, list); !errors.Is(err, problem("incompatible", "history")) {
		t.Fatal(err)
	}
}
