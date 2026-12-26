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
	"time"
)

// The first script in this isolated list describes only the tiny synthetic QA
// schema. The real baseline must reject it. No production history is imported.
func TestSecurityUpgrade(t *testing.T) {
	if os.Getenv("AXON_SECURITY_TEST") != "1" {
		t.Skip("requires a disposable local SQL Server test instance")
	}
	const dsn = "server=127.0.0.1;port=1433;trusted_connection=yes;encrypt=disable;database="
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	master, err := sql.Open("sqlserver", dsn+"master")
	must(t, err)
	defer master.Close()
	var nonce [12]byte
	rand.Read(nonce[:])
	name := fmt.Sprintf("AxonUpgradeQA_%x", nonce)
	_, err = master.Exec("CREATE DATABASE [" + name + "]")
	must(t, err)
	defer func() {
		_, err := master.Exec("DROP DATABASE [" + name + "]")
		if err != nil {
			t.Error(err)
		}
	}()
	db, err := sql.Open("sqlserver", dsn+name)
	must(t, err)
	defer db.Close()
	_, err = db.Exec(`CREATE TABLE dbo.Users(id int PRIMARY KEY);
 CREATE TABLE dbo.Permissions(id int IDENTITY PRIMARY KEY,code nvarchar(100) UNIQUE,description nvarchar(255));
 INSERT dbo.Permissions(code,description) VALUES('ADD_USERS','custom');`)
	must(t, err)
	var backupDir string
	must(t, db.QueryRow("SELECT CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultBackupPath'))").Scan(&backupDir))
	if !filepath.IsAbs(backupDir) {
		t.Fatal("no SQL test backup folder")
	}
	opt := Options{AppVersion: "qa", Allow: true, BackupDir: backupDir}
	var verdict Progress
	opt.Report = func(p Progress) { verdict = p }
	if err := Run(ctx, db, opt); err == nil || verdict.Status != "incompatible" || verdict.Code != "baseline" {
		t.Fatalf("bad baseline verdict: %v", err)
	}
	list, err := load(scripts)
	must(t, err)
	const check = "IF OBJECT_ID('dbo.Users','U') IS NULL THROW 51001,'missing fixture',1;"
	list[0] = migration{1, "001_test_fixture.sql", fmt.Sprintf("%x", sha256.Sum256([]byte(check))), check}
	list = list[:2]
	missing := opt
	missing.BackupDir = filepath.Join(backupDir, name+"_missing")
	if err := run(ctx, db, missing, list); err == nil {
		t.Fatal("backup failure allowed migration")
	}
	var count int
	must(t, db.QueryRow("SELECT COUNT(*) FROM sys.tables WHERE name IN ('schema_migrations','AxonSessions','AxonOperations')").Scan(&count))
	if count != 0 {
		t.Fatal("modified before verified backup")
	}
	var verified atomic.Int32
	opt.Report = func(p Progress) {
		if p.Status == "migrating" && p.Backup == "verified" && p.Done == 0 {
			verified.Add(1)
		}
	}
	done := make(chan error, 2)
	for range 2 {
		go func() { done <- run(ctx, db, opt, list) }()
	}
	first, second := <-done, <-done
	must(t, first)
	must(t, second)
	if verified.Load() != 1 {
		t.Fatal("expected one verified backup")
	}
	must(t, run(ctx, db, Options{AppVersion: "qa"}, list))
	must(t, db.QueryRow("SELECT COUNT(*) FROM dbo.Permissions WHERE code='ADD_USERS' AND description='custom'").Scan(&count))
	if count != 1 {
		t.Fatal("custom grant changed")
	}
	if err := run(ctx, db, opt, list[:1]); !errors.Is(err, problem("incompatible", "newer")) {
		t.Fatal("older backend accepted")
	}
	list[1].checksum = strings.Repeat("0", 64)
	if err := run(ctx, db, opt, list); !errors.Is(err, problem("incompatible", "checksum")) {
		t.Fatal("modified history accepted")
	}
	// Only remove this run's randomly named synthetic backup in the local SQL folder.
	files, err := os.ReadDir(backupDir)
	must(t, err)
	for _, f := range files {
		if strings.HasPrefix(f.Name(), "AxonPOS_"+name+"_qa_") && strings.HasSuffix(f.Name(), ".bak") && f.Type().IsRegular() {
			must(t, os.Remove(filepath.Join(backupDir, f.Name())))
		}
	}
}
