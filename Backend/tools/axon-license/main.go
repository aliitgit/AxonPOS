// Developer-only tool. Never ship this tool or its private key to customers.
package main

import (
	"casher/licensing"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func writeNew(path string, data []byte) error {
	f, e := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if e != nil {
		return e
	}
	_, e = f.Write(data)
	if e == nil {
		e = f.Sync()
	}
	ce := f.Close()
	if e == nil {
		e = ce
	}
	if e != nil {
		_ = os.Remove(path)
	}
	return e
}
func scan() ([]licensing.Drive, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return licensing.ScanDrives(ctx)
}
func run(args []string) error {
	return runWithScan(args, scan)
}
func runWithScan(args []string, scan func() ([]licensing.Drive, error)) error {
	if len(args) == 0 {
		return errors.New("commands: keygen, scan, issue, verify")
	}
	switch args[0] {
	case "keygen":
		f := flag.NewFlagSet("keygen", flag.ContinueOnError)
		priv := f.String("private", "", "private PEM path outside repository")
		pub := f.String("public", "", "public key output path")
		if e := f.Parse(args[1:]); e != nil {
			return e
		}
		if *priv == "" || *pub == "" {
			return errors.New("specify -private and -public")
		}
		if _, e := os.Lstat(*pub); !os.IsNotExist(e) {
			return errors.New("public output already exists or is inaccessible")
		}
		p, s, e := ed25519.GenerateKey(rand.Reader)
		if e != nil {
			return e
		}
		b, e := x509.MarshalPKCS8PrivateKey(s)
		if e != nil {
			return e
		}
		if e = writeNew(*priv, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: b})); e != nil {
			return e
		}
		if e = writeNew(*pub, []byte(base64.StdEncoding.EncodeToString(p)+"\n")); e != nil {
			return fmt.Errorf("private key created; public output failed: %w", e)
		}
		fmt.Println("Keys created. Keep the private key offline and protected.")
		return nil
	case "scan":
		if len(args) != 1 {
			return errors.New("usage: scan")
		}
		ds, e := scan()
		if e != nil {
			return e
		}
		if len(ds) == 0 {
			fmt.Println("No supported USB volume found")
		}
		for _, d := range ds {
			id, e := d.Fingerprint()
			if e != nil {
				fmt.Printf("%s %s: no usable serial\n", d.Root, d.Model)
				continue
			}
			fmt.Printf("%s model=%s fingerprint=%s\n", d.Root, d.Model, id)
		}
		return nil
	case "verify":
		if len(args) != 1 {
			return errors.New("usage: verify")
		}
		pub, err := licensing.EmbeddedPublicKey()
		if err != nil {
			return err
		}
		provider := licensing.USBProvider{PublicKey: pub, Scan: func(context.Context) ([]licensing.Drive, error) { return scan() }}
		if _, err := provider.Check(context.Background()); err != nil {
			return err
		}
		fmt.Println("Valid Axon POS USB license")
		return nil
	case "issue":
		f := flag.NewFlagSet("issue", flag.ContinueOnError)
		priv := f.String("private", "", "private PEM path")
		root := f.String("drive", "", "USB drive letter e.g. E:")
		id := f.String("id", "", "unique license ID")
		customer := f.String("customer", "", "customer name")
		expires := f.String("expires", "", "optional UTC RFC3339 expiration")
		if e := f.Parse(args[1:]); e != nil {
			return e
		}
		if *priv == "" || *root == "" || *id == "" || *customer == "" {
			return errors.New("specify -private -drive -id -customer")
		}
		ds, e := scan()
		if e != nil {
			return e
		}
		var selected *licensing.Drive
		for i := range ds {
			if strings.EqualFold(strings.TrimRight(ds[i].Root, `\`), strings.TrimRight(*root, `\`)) {
				if selected != nil {
					return errors.New("ambiguous USB drive")
				}
				selected = &ds[i]
			}
		}
		if selected == nil {
			return errors.New("selected drive is not a detected USB disk")
		}
		fingerprint, e := selected.Fingerprint()
		if e != nil {
			return e
		}
		raw, e := os.ReadFile(*priv)
		if e != nil {
			return e
		}
		block, _ := pem.Decode(raw)
		if block == nil {
			return errors.New("invalid PEM")
		}
		key, e := x509.ParsePKCS8PrivateKey(block.Bytes)
		if e != nil {
			return e
		}
		pk, ok := key.(ed25519.PrivateKey)
		if !ok {
			return errors.New("expected Ed25519 private key")
		}
		c := licensing.Claims{Version: 1, Product: licensing.Product, LicenseID: *id, Customer: *customer, Device: fingerprint, IssuedAt: time.Now().UTC()}
		if *expires != "" {
			t, e := time.Parse(time.RFC3339, *expires)
			if e != nil {
				return e
			}
			c.ExpiresAt = &t
		}
		data, e := licensing.Sign(c, pk)
		if e != nil {
			return e
		}
		dest := filepath.Join(selected.Root, licensing.Filename)
		if e = writeNew(dest, data); e != nil {
			return e
		}
		fmt.Println("License written:", dest)
		return nil
	default:
		return errors.New("unknown command")
	}
}
