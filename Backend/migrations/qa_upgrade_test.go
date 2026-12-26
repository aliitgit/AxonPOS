package migrations

import (
	"context"
	"crypto/rand"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// Only the local QA database can be upgraded. Restore the verified pre-upgrade
// backup under a fresh name and never replace any existing database or files.
func TestQALocalUpgrade(t *testing.T) {
	if os.Getenv("AXON_QA_UPGRADE") != "CasherDB_QA" {
		t.Skip("explicit local QA upgrade required")
	}
	const dsn = "server=127.0.0.1;port=1433;trusted_connection=yes;encrypt=disable;database="
	db, err := sql.Open("sqlserver", dsn+"CasherDB_QA")
	must(t, err)
	defer db.Close()
	var target string
	must(t, db.QueryRow("SELECT DB_NAME()").Scan(&target))
	if target != "CasherDB_QA" {
		t.Fatal("wrong target")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	snapshot := func(db *sql.DB) string {
		var all string
		for _, table := range []string{"Users", "Permissions", "UserPermissions", "UserWarehouses", "SystemSettings", "items", "casherSales", "customerAccounts", "customerLedger", "receiptVouchers", "WarehouseStocks", "StockMovements", "casherSaleItems"} {
			var value string
			cols := "*"
			if table == "items" {
				cols = "id,name,category_id,supplier_id,is_active,is_deleted,created_at,warehouse_id,code,CONVERT(nvarchar(500),notes),is_favorite"
			}
			if table == "casherSaleItems" {
				cols = "id,sale_id,item_id,packaging_id,quantity,unit_price,discount,line_total,notes,is_deleted,deleted_at,packaging_factor"
			}
			must(t, db.QueryRow("SELECT CONCAT(COUNT(*),':',CHECKSUM_AGG(BINARY_CHECKSUM("+cols+"))) FROM dbo."+table).Scan(&value))
			all += table + value
		}
		return all
	}
	before := snapshot(db)
	var version int
	must(t, db.QueryRow("SELECT MAX(version) FROM schema_migrations").Scan(&version))
	if version < 2 || version > Version() {
		t.Fatal("unexpected starting version", version)
	}
	verified := false
	opt := Options{Allow: true, AppVersion: "qa", Report: func(p Progress) {
		if p.Backup == "verified" {
			verified = true
		}
	}}
	must(t, Run(ctx, db, opt))
	if before != snapshot(db) {
		t.Fatal("QA records changed")
	}
	if version != Version() && !verified {
		t.Fatal("missing verified backup")
	}
	var bak, folder string
	must(t, db.QueryRow(`SELECT TOP 1 mf.physical_device_name, CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultDataPath'))
 FROM msdb.dbo.backupset b JOIN msdb.dbo.backupmediafamily mf ON mf.media_set_id=b.media_set_id
 WHERE b.database_name='CasherDB_QA' AND b.is_copy_only=1 AND b.has_backup_checksums=1
 AND mf.physical_device_name LIKE '%AxonPOS[_]CasherDB[_]QA[_]qa[_]%.bak' ORDER BY b.backup_set_id DESC`).Scan(&bak, &folder))
	if !filepath.IsAbs(bak) || !filepath.IsAbs(folder) {
		t.Fatal("SQL paths must be local")
	}
	var nonce [10]byte
	rand.Read(nonce[:])
	name := fmt.Sprintf("AxonRestoreQA_%x", nonce)
	base := filepath.Join(folder, name)
	master, err := sql.Open("sqlserver", dsn+"master")
	must(t, err)
	defer master.Close()
	_, err = master.ExecContext(ctx, "IF DB_ID(@p1) IS NOT NULL THROW 51000,'collision',1; RESTORE DATABASE ["+name+"] FROM DISK=@p2 WITH MOVE 'CasherDB' TO @p3,MOVE 'CasherDB_log' TO @p4,CHECKSUM,RECOVERY", name, bak, base+".mdf", base+".ldf")
	must(t, err)
	defer func() {
		_, err := master.Exec("IF EXISTS(SELECT 1 FROM sys.master_files WHERE database_id=DB_ID(@p1) AND file_id=1 AND physical_name=@p2) DROP DATABASE ["+name+"]", name, base+".mdf")
		if err != nil {
			t.Error(err)
		}
	}()
	restored, err := sql.Open("sqlserver", dsn+name)
	must(t, err)
	defer restored.Close()
	pre := snapshot(restored)
	if version != Version() && pre != before {
		t.Fatal("restored copy mismatch")
	}
	verified = false
	must(t, Run(ctx, restored, opt))
	if !verified || pre != snapshot(restored) {
		t.Fatal("restored upgrade verification")
	}
	must(t, Run(ctx, restored, Options{AppVersion: "qa"}))
	t.Log("QA restored and upgraded with verified backup and unchanged data, settings and grants")
}
