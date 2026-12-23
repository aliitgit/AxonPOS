package migrations

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

const createHistory = `
IF OBJECT_ID(N'dbo.schema_migrations', N'U') IS NULL
BEGIN
 CREATE TABLE dbo.schema_migrations (
  version INT NOT NULL PRIMARY KEY,
  name NVARCHAR(255) NOT NULL,
  checksum VARCHAR(64) NOT NULL,
  app_version VARCHAR(30) NULL,
  applied_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  execution_time_ms INT NULL
 );
END;`

// Validate the complete column contract and single-column primary key before reading history.
const checkHistory = `
DECLARE @id int=OBJECT_ID(N'dbo.schema_migrations');
SELECT CASE
 WHEN @id IS NULL THEN 0
 WHEN OBJECT_ID(N'dbo.schema_migrations',N'U') IS NULL THEN -1
 WHEN (SELECT COUNT(*) FROM sys.columns WHERE object_id=@id)<>6 THEN -1
 WHEN EXISTS (
   SELECT name,TYPE_NAME(user_type_id),max_length,is_nullable FROM sys.columns WHERE object_id=@id
   EXCEPT SELECT * FROM (VALUES
   ('version','int',4,0),('name','nvarchar',510,0),('checksum','varchar',64,0),
   ('app_version','varchar',30,1),('applied_at','datetime2',8,0),('execution_time_ms','int',4,1)
   ) expected(col,typ,len,nullable)
 ) THEN -1
 WHEN EXISTS (SELECT 1 FROM sys.columns WHERE object_id=@id AND
   (is_identity=1 OR is_computed=1 OR (name='applied_at' AND (scale<>7 OR
    ISNULL(LOWER(REPLACE(REPLACE(REPLACE(OBJECT_DEFINITION(default_object_id),'(',''),')',''),' ','')),'')<>'sysutcdatetime')))) THEN -1
 WHEN NOT EXISTS (SELECT 1 FROM sys.indexes i JOIN sys.index_columns c
   ON i.object_id=c.object_id AND i.index_id=c.index_id
   WHERE i.object_id=@id AND i.is_primary_key=1 AND i.is_disabled=0 AND c.key_ordinal>0
   GROUP BY i.index_id HAVING COUNT(*)=1 AND MAX(COL_NAME(@id,c.column_id))='version') THEN -1
 ELSE 1 END`

func history(ctx context.Context, conn *sql.Conn, list []migration) (int, bool, error) {
	var state int
	if err := conn.QueryRowContext(ctx, checkHistory).Scan(&state); err != nil {
		return 0, false, err
	}
	if state < 0 {
		return 0, true, problem("incompatible", "history")
	}
	if state == 0 {
		return 0, false, nil
	}
	rows, err := conn.QueryContext(ctx, "SELECT version,name,checksum FROM dbo.schema_migrations ORDER BY version")
	if err != nil {
		return 0, true, err
	}
	defer rows.Close()
	count := 0
	for rows.Next() {
		var v int
		var name, sum string
		if err = rows.Scan(&v, &name, &sum); err != nil {
			return count, true, err
		}
		if v > len(list) {
			return count, true, problem("incompatible", "newer")
		}
		if v != count+1 || list[count].name != name || list[count].checksum != sum {
			return count, true, problem("incompatible", "checksum")
		}
		count++
	}
	return count, true, rows.Err()
}

func apply(ctx context.Context, conn *sql.Conn, m migration, app string) error {
	start := time.Now()
	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "SET XACT_ABORT ON"); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, m.batch); err != nil {
		return fmt.Errorf("run %s: %w", m.name, err)
	}
	if m.version == 1 {
		if _, err = tx.ExecContext(ctx, createHistory); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO dbo.schema_migrations(version,name,checksum,app_version,execution_time_ms)
 VALUES(@p1,@p2,@p3,@p4,@p5)`, m.version, m.name, m.checksum, app, time.Since(start).Milliseconds())
	if err != nil {
		return fmt.Errorf("record %s: %w", m.name, err)
	}
	// An existing trigger must not suppress or rewrite the registration.
	var recorded int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM dbo.schema_migrations
      WHERE version=@p1 AND name=@p2 AND checksum=@p3`, m.version, m.name, m.checksum).Scan(&recorded); err != nil {
		return err
	}
	if recorded != 1 {
		return problem("incompatible", "history")
	}
	return tx.Commit()
}
