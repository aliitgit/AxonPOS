package migrations

import (
	"casher/config"
	"context"
	"crypto/rand"
	"database/sql"
	"fmt"
	"regexp"
	"strings"
	"time"
)

var fileChars = regexp.MustCompile(`[^a-zA-Z0-9_.-]`)

// Paths are resolved by the SQL Server service, never by Electron or Go's host filesystem.
func backup(ctx context.Context, conn *sql.Conn, dir, version string) (string, error) {
	var db, serverDir string
	if err := conn.QueryRowContext(ctx, `SELECT DB_NAME(),ISNULL(CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultBackupPath')),N'')`).Scan(&db, &serverDir); err != nil {
		return "", err
	}
	if dir == "" {
		dir = serverDir
	}
	if !config.BackupPath(dir, true) {
		return "", fmt.Errorf("invalid backup directory")
	}
	sep := "\\"
	if strings.HasPrefix(dir, "/") {
		sep = "/"
	} else if !strings.HasPrefix(dir, `\\`) && !(len(dir) >= 3 && dir[1] == ':' && (dir[2] == '\\' || dir[2] == '/')) {
		return "", fmt.Errorf("missing absolute SQL Server backup directory")
	}
	var nonce [12]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return "", err
	}
	file := fmt.Sprintf("%s%sAxonPOS_%s_%s_%s_%x.bak", strings.TrimRight(dir, "/\\"), sep, fileChars.ReplaceAllString(db, "_"), fileChars.ReplaceAllString(version, "_"), time.Now().UTC().Format("20060102T150405Z"), nonce)
	if len(file) > 259 {
		return "", fmt.Errorf("SQL Server backup path too long")
	}
	if _, err := conn.ExecContext(ctx, `BACKUP DATABASE @p1 TO DISK = @p2 WITH COPY_ONLY, CHECKSUM, NOINIT, STOP_ON_ERROR`, db, file); err != nil {
		return "", fmt.Errorf("copy-only backup: %w", err)
	}
	if _, err := conn.ExecContext(ctx, `RESTORE VERIFYONLY FROM DISK = @p1 WITH CHECKSUM, STOP_ON_ERROR`, file); err != nil {
		return "", fmt.Errorf("verify backup: %w", err)
	}
	return file, nil
}
