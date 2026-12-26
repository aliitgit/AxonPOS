package handlers

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestScheduleClock(t *testing.T) {
	p := backupPlan{Auto: true, Hours: 24, Keep: 5}
	last := sql.NullTime{Valid: true, Time: time.Date(2026, 1, 1, 2, 1, 0, 0, time.UTC)}
	due := time.Date(2026, 1, 2, 2, 0, 0, 0, time.UTC)
	if p.due(due, last) {
		t.Fatal("legacy settings must not opt in")
	}
	p.Clock = "02:00"
	if !p.due(due, last) || p.due(due.Add(-time.Minute), last) {
		t.Fatal("wrong daily boundary")
	}
	p.Hours = 6
	if !p.due(last.Time.Add(6*time.Hour), last) || p.due(last.Time.Add(time.Hour), last) {
		t.Fatal("wrong interval")
	}
	p.Auto = false
	if p.due(due, last) {
		t.Fatal("disabled backup")
	}
}

// Copy only the column definitions of the QA settings table. The new catalog
// has no customer records and its two test backups use a unique directory.
func TestAuroraSQL(t *testing.T) {
	if os.Getenv("AXON_QA") != "CasherDB_QA" {
		t.Skip("local QA only")
	}
	const dsn = "server=127.0.0.1;port=1433;trusted_connection=yes;encrypt=disable;database="
	source, err := sql.Open("sqlserver", dsn+"CasherDB_QA")
	if err != nil {
		t.Fatal(err)
	}
	defer source.Close()
	var dbname, root string
	if err := source.QueryRow("SELECT DB_NAME(),CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultBackupPath'))").Scan(&dbname, &root); err != nil || dbname != "CasherDB_QA" || !filepath.IsAbs(root) {
		t.Fatal("check QA environment")
	}
	var nonce [10]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		t.Fatal(err)
	}
	name := fmt.Sprintf("AxonAuroraQA_%x", nonce)
	if _, err := source.Exec("CREATE DATABASE [" + name + "]"); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if _, err := source.Exec("DROP DATABASE [" + name + "]"); err != nil {
			t.Error(err)
		}
	}()
	db, err := sql.Open("sqlserver", dsn+name)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := db.QueryRow("SELECT DB_NAME()").Scan(&dbname); err != nil || dbname != name {
		t.Fatal("wrong QA target")
	}
	if _, err := db.Exec(`SELECT TOP 0 * INTO dbo.SystemSettings FROM CasherDB_QA.dbo.SystemSettings;
 ALTER TABLE dbo.SystemSettings ADD DEFAULT SYSDATETIME() FOR updated_at`); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if err := ensureDefaultSettings(ctx, db); err != nil {
		t.Fatal(err)
	}
	read := func() string {
		s, err := getCurrentSettings(ctx, db)
		if err != nil {
			t.Fatal(err)
		}
		return setupRevision(s)
	}
	put := func(input map[string]any, expect int) {
		t.Helper()
		raw, _ := json.Marshal(input)
		r := httptest.NewRequest("PUT", "/api/settings/setup", bytes.NewReader(raw))
		r = r.WithContext(context.WithValue(context.WithValue(ctx, "role_id", 1), "user_id", 17))
		w := httptest.NewRecorder()
		SetupSettings(db)(w, r)
		if w.Code != expect {
			t.Fatalf("expected %d got %d %s", expect, w.Code, w.Body.String())
		}
	}
	id := map[string]any{"revision": read(), "identity": setupIdentity{Name: "متجر الاختبار"}}
	put(id, 400)
	id["confirm"] = true
	put(id, 200)
	put(id, 409)
	dir := filepath.Join(root, name)
	plan := map[string]any{"revision": read(), "confirm": true, "backup": backupPlan{Auto: true, Keep: 5, Hours: 24, Clock: "00:00"}, "path": dir}
	put(plan, 200)
	get := func() string {
		s, err := getCurrentSettings(ctx, db)
		if err != nil || s.ProjectName != "متجر الاختبار" || s.LastBackupFile == "" || filepath.Dir(s.LastBackupFile) != dir {
			t.Fatalf("settings or backup missing %v", err)
		}
		return s.LastBackupFile
	}
	first := get()
	if _, err := db.Exec("UPDATE dbo.SystemSettings SET last_backup_at=DATEADD(day,-2,SYSDATETIME())"); err != nil {
		t.Fatal(err)
	}
	tryScheduledBackup(ctx, db)
	second := get()
	if second == first {
		t.Fatal("missing scheduled backup")
	}
	tryScheduledBackup(ctx, db)
	if second != get() {
		t.Fatal("duplicate backup")
	}
	// Remove only this run's verified synthetic backup files.
	for _, file := range []string{first, second} {
		if err := os.Remove(file); err != nil {
			t.Error(err)
		}
	}
	if err := os.Remove(dir); err != nil {
		t.Error(err)
	}
}
