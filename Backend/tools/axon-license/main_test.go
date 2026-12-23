package main

import (
	"casher/licensing"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDeveloperTool(t *testing.T) {
	keys := t.TempDir()
	drive := licensing.Drive{Root: t.TempDir(), Serial: "test-001", Model: "test"}
	scan := func() ([]licensing.Drive, error) { return []licensing.Drive{drive}, nil }
	priv, pub := filepath.Join(keys, "private.pem"), filepath.Join(keys, "public.txt")
	gen := []string{"keygen", "-private", priv, "-public", pub}
	issue := []string{"issue", "-private", priv, "-drive", drive.Root, "-id", "testing", "-customer", "QA"}
	for _, cmd := range [][]string{gen, {"scan"}, issue} {
		if err := runWithScan(cmd, scan); err != nil {
			t.Fatal(err)
		}
	}
	for _, cmd := range [][]string{gen, issue, {"verify"}} {
		if runWithScan(cmd, scan) == nil {
			t.Fatal("unexpected overwrite or acceptance of untrusted test key")
		}
	}
	data, err := os.ReadFile(filepath.Join(drive.Root, licensing.Filename))
	if err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(pub)
	if err != nil {
		t.Fatal(err)
	}
	p, err := licensing.DecodePublicKey(string(b))
	if err != nil {
		t.Fatal(err)
	}
	id, _ := drive.Fingerprint()
	if _, err := licensing.Verify(data, p, id, time.Now()); err != nil {
		t.Fatal(err)
	}
}
