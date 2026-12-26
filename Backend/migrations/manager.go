// Package migrations runs the embedded Axon POS schema upgrades before API startup.
package migrations

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"

	mssql "github.com/microsoft/go-mssqldb"
)

type Options struct {
	AppVersion string
	Allow      bool
	BackupDir  string
	Report     func(Progress)
}

type Progress struct {
	Status    string `json:"status"`
	Connected bool   `json:"connected"`
	Backup    string `json:"backup"`
	Current   string `json:"current"`
	Done      int    `json:"done"`
	Total     int    `json:"total"`
	Code      string `json:"code,omitempty"`
}
type failure struct{ status, code string }

func (f failure) Error() string         { return f.status + ": " + f.code }
func problem(status, code string) error { return failure{status, code} }

func Run(ctx context.Context, db *sql.DB, opt Options) error {
	list, err := load(scripts)
	if err != nil {
		if opt.Report != nil {
			opt.Report(Progress{Status: "failed", Connected: true, Code: "files"})
		}
		return err
	}
	return run(ctx, db, opt, list)
}

func run(ctx context.Context, db *sql.DB, opt Options, list []migration) (err error) {
	p := Progress{Connected: true, Total: len(list), Backup: "none"}
	emit := func(status string) {
		p.Status = status
		if opt.Report != nil {
			opt.Report(p)
		}
	}
	defer func() {
		if err == nil {
			p.Current = ""
			emit("completed")
			return
		}
		f := failure{"failed", "database"}
		var sqlErr mssql.Error
		switch {
		case ctx.Err() != nil:
			f.code = "cancelled"
		case errors.As(err, &f):
		case errors.As(err, &sqlErr):
			switch sqlErr.Number {
			case 51001:
				f = failure{"incompatible", "baseline"}
			case 229, 262, 297, 15151:
				f.code = "permissions"
			}
		}
		if p.Backup == "running" {
			p.Backup = "failed"
			if ctx.Err() == nil {
				f.code = "backup"
			}
		}
		p.Code = f.code
		emit(f.status)
		// The renderer receives only fixed error codes. Avoid logging connection strings or data values.
		if errors.As(err, &sqlErr) {
			log.Printf("migration %s %s SQL %d line %d", p.Current, f.code, sqlErr.Number, sqlErr.LineNo)
			for _, detail := range sqlErr.All {
				if detail.Number != sqlErr.Number {
					log.Printf("migration SQL detail %d line %d", detail.Number, detail.LineNo)
				}
			}
		} else {
			log.Printf("migration %s %s (%T)", p.Current, f.code, err)
		}
	}()
	emit("checking")
	if len(opt.AppVersion) > 30 || strings.TrimSpace(opt.AppVersion) == "" {
		return problem("failed", "files")
	}
	conn, err := db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	var supported int
	if err = conn.QueryRowContext(ctx, `SELECT CASE WHEN DB_ID()>4 AND
 CONVERT(int,SERVERPROPERTY('ProductMajorVersion'))>=14 AND compatibility_level>=110 THEN 1 ELSE 0 END
 FROM sys.databases WHERE database_id=DB_ID()`).Scan(&supported); err != nil {
		return err
	}
	if supported == 0 {
		return problem("incompatible", "server")
	}

	inspect := func() (bool, error) {
		done, exists, e := history(ctx, conn, list)
		p.Done = done
		if done < len(list) {
			p.Current = list[done].name
		}
		return exists, e
	}
	_, err = inspect()
	if err != nil || p.Done == len(list) {
		return err
	}
	if !opt.Allow {
		emit("waiting-for-admin")
		ticker := time.NewTicker(1500 * time.Millisecond)
		defer ticker.Stop()
		deadline := time.NewTimer(45 * time.Second)
		defer deadline.Stop()
		for {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-deadline.C:
				return problem("failed", "admin")
			case <-ticker.C:
				before := p.Done
				if _, err = inspect(); err != nil || p.Done == len(list) {
					return err
				}
				if p.Done != before {
					emit("waiting-for-admin")
				}
			}
		}
	}

	emit("waiting-for-lock")
	if err = acquire(ctx, conn, 60000); err != nil {
		return err
	}
	defer func() {
		// Cancellation must not return a locked session to the pool.
		if e := release(conn); e != nil && err == nil {
			err = e
		}
	}()
	exists, err := inspect()
	if err != nil || p.Done == len(list) {
		return err
	}
	emit("checking")
	var allowed int
	if err = conn.QueryRowContext(ctx, `SELECT CASE WHEN
 HAS_PERMS_BY_NAME(DB_NAME(),'DATABASE','BACKUP DATABASE')=1 AND
 ((@p1=0 AND HAS_PERMS_BY_NAME(DB_NAME(),'DATABASE','CREATE TABLE')=1 AND HAS_PERMS_BY_NAME('dbo','SCHEMA','ALTER')=1)
 OR (@p1=1 AND HAS_PERMS_BY_NAME('dbo.schema_migrations','OBJECT','INSERT')=1))
 THEN 1 ELSE 0 END`, exists).Scan(&allowed); err != nil {
		return err
	}
	if allowed != 1 {
		return problem("failed", "permissions")
	}
	if p.Done == 0 {
		// Baseline is strictly read-only. Recheck it in the registration transaction too.
		if _, err = conn.ExecContext(ctx, list[0].batch); err != nil {
			return err
		}
	}
	for _, pending := range list[p.Done:] {
		var target string
		switch pending.name {
		case "003_sale_unit_cost.sql":
			target = "dbo.casherSaleItems"
		case "004_item_notes_unicode.sql":
			target = "dbo.items"
		}
		if target != "" {
			if err = conn.QueryRowContext(ctx, "SELECT ISNULL(HAS_PERMS_BY_NAME(@p1,'OBJECT','ALTER'),0)", target).Scan(&allowed); err != nil {
				return err
			}
			if allowed != 1 {
				return problem("failed", "permissions")
			}
		}
		if pending.name != "002_sessions_and_operations.sql" {
			continue
		}
		if err = conn.QueryRowContext(ctx, `SELECT CASE WHEN
   HAS_PERMS_BY_NAME(DB_NAME(),'DATABASE','CREATE TABLE')=1 AND
   HAS_PERMS_BY_NAME('dbo','SCHEMA','ALTER')=1 AND
   HAS_PERMS_BY_NAME('dbo.Users','OBJECT','REFERENCES')=1 AND
   HAS_PERMS_BY_NAME('dbo.Permissions','OBJECT','SELECT')=1 AND
   HAS_PERMS_BY_NAME('dbo.Permissions','OBJECT','INSERT')=1
   THEN 1 ELSE 0 END`).Scan(&allowed); err != nil {
			return err
		}
		if allowed != 1 {
			return problem("failed", "permissions")
		}
	}
	p.Backup = "running"
	emit("backup")
	_, err = backup(ctx, conn, opt.BackupDir, opt.AppVersion)
	if err != nil {
		return err
	}
	log.Print("migration backup verified")
	p.Backup = "verified"
	for _, m := range list[p.Done:] {
		p.Current = m.name
		emit("migrating")
		if err = apply(ctx, conn, m, opt.AppVersion); err != nil {
			return err
		}
		p.Done++
	}
	_, err = inspect()
	if err == nil && p.Done != len(list) {
		return problem("incompatible", "history")
	}
	return err
}

const resource = "AxonPOS.SchemaMigration"

func discard(conn *sql.Conn) {
	_ = conn.Raw(func(any) error { return driver.ErrBadConn })
}
func acquire(ctx context.Context, conn *sql.Conn, timeoutMS int) error {
	var result int
	err := conn.QueryRowContext(ctx, `DECLARE @r int;
 EXEC @r=sys.sp_getapplock @Resource=@p1,@LockMode='Exclusive',@LockOwner='Session',@LockTimeout=@p2,@DbPrincipal='public';
 SELECT @r;`, resource, timeoutMS).Scan(&result)
	if err != nil {
		discard(conn)
		return fmt.Errorf("acquire: %w", err)
	}
	switch result {
	case 0, 1:
		return nil
	case -1:
		return problem("failed", "timeout")
	case -2:
		return problem("failed", "cancelled")
	default:
		return problem("failed", "lock")
	}
}
func release(conn *sql.Conn) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var result int
	err := conn.QueryRowContext(ctx, `DECLARE @r int;
 EXEC @r=sys.sp_releaseapplock @Resource=@p1,@LockOwner='Session',@DbPrincipal='public';
 SELECT @r;`, resource).Scan(&result)
	if err != nil || result < 0 {
		discard(conn)
		return problem("failed", "lock")
	}
	return nil
}
