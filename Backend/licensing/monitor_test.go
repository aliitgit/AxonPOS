package licensing

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestOfflineUSBStates(t *testing.T) {
	d, c, p, k, raw := fixture(t)
	var drives []Drive
	provider := USBProvider{PublicKey: p, Scan: func(context.Context) ([]Drive, error) { return drives, nil }}
	state := func(want string) {
		t.Helper()
		got, err := provider.Check(context.Background())
		if want == "active" {
			if err != nil || got.LicenseID != c.LicenseID {
				t.Fatal(want, err)
			}
			return
		}
		if err == nil || failureStatus(err).State != want {
			t.Fatal(want, err)
		}
	}
	put := func(b []byte) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(d.Root, Filename), b, 0600); err != nil {
			t.Fatal(err)
		}
	}
	state("missing_usb")
	drives = []Drive{d}
	state("missing_license")
	put(raw)
	state("active")
	other := d
	other.Serial = "another disk"
	drives = []Drive{other}
	state("hardware_mismatch")
	other.Serial = "0000"
	drives = []Drive{other}
	state("hardware_mismatch")
	d.Root = t.TempDir()
	drives = []Drive{other, d}
	put(raw)
	state("active")
	drives = []Drive{d}
	_, foreign, _ := ed25519.GenerateKey(rand.Reader)
	forged, _ := Sign(c, foreign)
	put(forged)
	state("invalid_signature")
	var env envelope
	if err := json.Unmarshal(raw, &env); err != nil {
		t.Fatal(err)
	}
	env.Payload = base64.StdEncoding.EncodeToString([]byte("{}"))
	tampered, _ := json.Marshal(env)
	put(tampered)
	state("invalid_signature")
	put(raw[:12])
	state("invalid_signature")
	put(make([]byte, maxLicenseSize+1))
	state("invalid_signature")
	signed := func(v Claims) {
		payload, _ := json.Marshal(v)
		b, _ := json.Marshal(envelope{base64.StdEncoding.EncodeToString(payload), base64.StdEncoding.EncodeToString(ed25519.Sign(k, payload))})
		put(b)
	}
	c.Product = "Unknown"
	signed(c)
	state("verification_error")
	c.Product = Product
	c.IssuedAt = time.Now().Add(-2 * time.Hour)
	expired := time.Now().Add(-time.Hour)
	c.ExpiresAt = &expired
	signed(c)
	state("expired")
	provider.PublicKey = nil
	state("verification_error")
}

type blockingProvider struct {
	runs    atomic.Int32
	release chan struct{}
}

func (p *blockingProvider) Check(ctx context.Context) (Claims, error) {
	p.runs.Add(1)
	select {
	case <-ctx.Done():
		return Claims{}, ctx.Err()
	case <-p.release:
		return Claims{LicenseID: "fixture"}, nil
	}
}

func TestCoalescingTimeoutAndCancellation(t *testing.T) {
	provider := &blockingProvider{release: make(chan struct{})}
	m := NewManager(provider)
	m.timeLimit = 100 * time.Millisecond
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	done := make(chan struct{})
	go func() { m.Run(ctx); close(done) }()
	var wait sync.WaitGroup
	for i := 0; i < 25; i++ {
		wait.Add(1)
		go func() { defer wait.Done(); m.recheck(ctx) }()
	}
	wait.Wait()
	if m.Status().State != "verification_error" || provider.runs.Load() != 1 {
		t.Fatal(m.Status(), provider.runs.Load())
	}
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("monitor did not stop")
	}
	if m.Status().Valid {
		t.Fatal("active after stop")
	}
}

func TestRemovalAllowsInFlightCompletionAndReconnect(t *testing.T) {
	d, _, pub, _, raw := fixture(t)
	if err := os.WriteFile(filepath.Join(d.Root, Filename), raw, 0600); err != nil {
		t.Fatal(err)
	}
	var inserted atomic.Bool
	m := NewManager(USBProvider{PublicKey: pub, Scan: func(context.Context) ([]Drive, error) {
		if inserted.Load() {
			return []Drive{d}, nil
		}
		return nil, nil
	}})
	m.interval = 15 * time.Millisecond
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	go m.Run(ctx)
	started, finish, done := make(chan struct{}), make(chan struct{}), make(chan struct{})
	h := m.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-finish
		w.WriteHeader(http.StatusCreated)
	}))
	get := func(path string, local bool) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", path, nil)
		if local {
			r.RemoteAddr = "127.0.0.1:4040"
			r.Header.Set("X-Axon-Desktop", "1")
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	change := func(present bool) {
		t.Helper()
		inserted.Store(present)
		for {
			m.recheck(ctx)
			if ctx.Err() != nil {
				t.Fatal("monitor timeout")
			}
			if m.Status().Valid == present {
				return
			}
		}
	}
	change(false)
	if get("/api/sales", false).Code != 423 {
		t.Fatal("startup unlocked")
	}
	change(true)
	if strings.Contains(get("/license/status", false).Body.String(), "customer") {
		t.Fatal("public identity leak")
	}
	body := get("/license/status", true).Body.String()
	if !strings.Contains(body, "test customer") || strings.Contains(body, d.Serial) || strings.Contains(body, "device") {
		t.Fatal("desktop fields")
	}
	go func() {
		defer close(done)
		if get("/api/sales", false).Code != 201 {
			t.Error("interrupted")
		}
	}()
	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal("request not started")
	}
	change(false)
	if get("/api/sales", false).Code != 423 {
		t.Fatal("new request admitted")
	}
	close(finish)
	<-done
	change(true)
	expiry := time.Now().Add(-time.Minute)
	m.mu.Lock()
	m.status.ExpiresAt = &expiry
	m.mu.Unlock()
	if m.Status().State != "expired" {
		t.Fatal("expiry between scans")
	}
}

func TestScannerFailure(t *testing.T) {
	_, _, pub, _, _ := fixture(t)
	_, err := (USBProvider{PublicKey: pub, Scan: func(context.Context) ([]Drive, error) { return nil, errors.New("scan failed") }}).Check(context.Background())
	if failureStatus(err).State != "verification_error" {
		t.Fatal(err)
	}
}
