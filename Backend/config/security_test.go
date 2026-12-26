package config

import (
	"bytes"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestSigningKey(t *testing.T) {
	dir := t.TempDir()
	a, err := signingKeyAt(dir)
	if err != nil {
		t.Fatal(err)
	}
	b, err := signingKeyAt(dir)
	if err != nil || len(a) != 32 || !bytes.Equal(a, b) {
		t.Fatal("key did not persist")
	}
	file := filepath.Join(dir, "session-v2.key")
	sealed, err := os.ReadFile(file)
	if err != nil || runtime.GOOS == "windows" && bytes.Equal(a, sealed) {
		t.Fatal("unprotected key")
	}
	if err = os.WriteFile(file, []byte("invalid"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = signingKeyAt(dir); err == nil {
		t.Fatal("corrupt key silently replaced")
	}
}
func TestBackupPaths(t *testing.T) {
	t.Setenv("AXON_BACKUP_ROOT", `D:\SQL`)
	for _, p := range []string{`D:\SQL\..\Other`, `D:\SQL2\data`, `D:\SQL\x:ads`, `D:\SQL\CON`, `\\server\share`, `D:folder`, `C:\Windows`} {
		if BackupPath(p, false) {
			t.Fatal(p)
		}
	}
	if !BackupPath(`D:\SQL\Axon`, false) || !BackupPath(`C:\Program Files\SQL\Backup\`, true) {
		t.Fatal("valid SQL path refused")
	}
}
