package licensing

import (
	"context"
	"crypto/ed25519"
	"errors"
	"io"
	"os"
	"path/filepath"
	"time"
)

type Provider interface {
	Check(context.Context) (Claims, error)
}
type USBProvider struct {
	PublicKey ed25519.PublicKey
	Scan      func(context.Context) ([]Drive, error)
}

func (USBProvider) KeyType() string { return "USB" }

func (p USBProvider) Check(ctx context.Context) (Claims, error) {
	if len(p.PublicKey) != ed25519.PublicKeySize {
		return Claims{}, errors.New("license public key unavailable")
	}
	scan := p.Scan
	if scan == nil {
		scan = ScanDrives
	}
	drives, err := scan(ctx)
	if err != nil {
		return Claims{}, err
	}
	if len(drives) == 0 {
		return Claims{}, errMissingUSB
	}
	failure := errMissingFile
	for _, d := range drives {
		if ctx.Err() != nil {
			return Claims{}, ctx.Err()
		}
		path := filepath.Join(d.Root, Filename)
		info, err := os.Lstat(path)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil || !info.Mode().IsRegular() || info.Size() > maxLicenseSize {
			failure = errSignature
			continue
		}
		id, err := d.Fingerprint()
		if err != nil {
			failure = errMismatch
			continue
		}
		f, err := os.Open(path)
		if err != nil {
			failure = err
			continue
		}
		raw, err := io.ReadAll(io.LimitReader(f, maxLicenseSize+1))
		_ = f.Close()
		if err != nil {
			failure = err
			continue
		}
		c, err := Verify(raw, p.PublicKey, id, time.Now())
		if err == nil {
			return c, nil
		}
		failure = err
	}
	return Claims{}, failure
}
