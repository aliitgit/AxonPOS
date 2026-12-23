package licensing

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

func fixture(t *testing.T) (Drive, Claims, ed25519.PublicKey, ed25519.PrivateKey, []byte) {
	t.Helper()
	p, k, e := ed25519.GenerateKey(rand.Reader)
	if e != nil {
		t.Fatal(e)
	}
	d := Drive{Root: t.TempDir(), Serial: "USB1234", Model: "Test Flash"}
	id, _ := d.Fingerprint()
	c := Claims{Version: 1, Product: Product, LicenseID: "test", Customer: "test customer", Device: id, IssuedAt: time.Now().UTC()}
	b, e := Sign(c, k)
	if e != nil {
		t.Fatal(e)
	}
	return d, c, p, k, b
}
func TestVerify(t *testing.T) {
	d, c, p, k, b := fixture(t)
	id, _ := d.Fingerprint()
	if _, e := Verify(b, p, id, time.Now()); e != nil {
		t.Fatal(e)
	}
	if _, e := Verify(b, p, "other", time.Now()); e == nil {
		t.Fatal("wrong USB accepted")
	}
	var env envelope
	_ = json.Unmarshal(b, &env)
	env.Signature = "AAAA"
	bad, _ := json.Marshal(env)
	if _, e := Verify(bad, p, id, time.Now()); e == nil {
		t.Fatal("tampering accepted")
	}
	expiry := time.Now().Add(time.Hour)
	c.ExpiresAt = &expiry
	b, e := Sign(c, k)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = Verify(b, p, id, expiry); e == nil {
		t.Fatal("expired accepted")
	}
	if _, e = (Drive{Serial: "00000"}).Fingerprint(); e == nil {
		t.Fatal("missing serial accepted")
	}
}
func TestUSBProvider(t *testing.T) {
	d, _, p, _, b := fixture(t)
	if e := os.WriteFile(filepath.Join(d.Root, Filename), b, 0600); e != nil {
		t.Fatal(e)
	}
	provider := USBProvider{PublicKey: p, Scan: func(context.Context) ([]Drive, error) { return []Drive{d}, nil }}
	if _, e := provider.Check(context.Background()); e != nil {
		t.Fatal(e)
	}
	d.Serial = "copy"
	if _, e := provider.Check(context.Background()); e == nil {
		t.Fatal("copied file accepted")
	}
	d.Serial = "USB1234"
	_ = os.Remove(filepath.Join(d.Root, Filename))
	if _, e := provider.Check(context.Background()); e == nil {
		t.Fatal("removed file accepted")
	}
}

type fake struct{ valid atomic.Bool }

func (f *fake) Check(context.Context) (Claims, error) {
	if !f.valid.Load() {
		return Claims{}, errors.New("removed")
	}
	return Claims{LicenseID: "test"}, nil
}
func TestGate(t *testing.T) {
	p := &fake{}
	m := NewManager(p)
	m.interval = 5 * time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	h := m.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	request := func(path string) int {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		return w.Code
	}
	if request("/sales") != 423 || request("/license/status") != 200 {
		t.Fatal("startup gate")
	}
	go m.Run(ctx)
	wait := func(valid bool) {
		t.Helper()
		deadline := time.Now().Add(time.Second)
		for m.Status().Valid != valid && time.Now().Before(deadline) {
			time.Sleep(time.Millisecond)
		}
		if m.Status().Valid != valid {
			t.Fatal("status timeout")
		}
	}
	p.valid.Store(true)
	wait(true)
	if request("/sales") != 204 {
		t.Fatal("active gate")
	}
	p.valid.Store(false)
	wait(false)
	if request("/sales") != 423 {
		t.Fatal("removal gate")
	}
	p.valid.Store(true)
	wait(true)
	m.mu.Lock()
	m.lastSuccess = time.Now().Add(-time.Hour)
	m.mu.Unlock()
	if m.Status().Valid {
		t.Fatal("stale gate")
	}
}
