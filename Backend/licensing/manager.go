package licensing

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"sync"
	"time"
)

type Status struct {
	Valid        bool       `json:"valid"`
	State        string     `json:"state"`
	LicenseID    string     `json:"license_id,omitempty"`
	Customer     string     `json:"customer,omitempty"`
	IssuedAt     *time.Time `json:"issued_at,omitempty"`
	ExpiresAt    *time.Time `json:"expires_at,omitempty"`
	KeyType      string     `json:"key_type,omitempty"`
	USBConnected bool       `json:"usb_connected"`
}

type Manager struct {
	provider                    Provider
	mu                          sync.RWMutex
	status                      Status
	lastSuccess                 time.Time
	interval, timeLimit, maxAge time.Duration
	wake                        chan struct{}
	checked                     chan struct{}
	scanning                    bool
	once                        sync.Once
}

func NewManager(p Provider) *Manager {
	return &Manager{provider: p, status: Status{State: "checking"}, interval: 2 * time.Second, timeLimit: 5 * time.Second, maxAge: 8 * time.Second, wake: make(chan struct{}, 1), checked: make(chan struct{})}
}

func failureStatus(err error) Status {
	switch {
	case errors.Is(err, errMissingUSB):
		return Status{State: "missing_usb"}
	case errors.Is(err, errMissingFile):
		return Status{State: "missing_license", USBConnected: true}
	case errors.Is(err, errSignature):
		return Status{State: "invalid_signature", USBConnected: true}
	case errors.Is(err, errMismatch):
		return Status{State: "hardware_mismatch", USBConnected: true}
	case errors.Is(err, errExpired):
		return Status{State: "expired", USBConnected: true}
	default:
		return Status{State: "verification_error"}
	}
}

// One owner for all scans, including manual requests. Never launch a second
// enumeration while the previous PowerShell process is still running.
func (m *Manager) Run(ctx context.Context) {
	m.once.Do(func() {
		defer func() {
			m.mu.Lock()
			m.status = Status{State: "verification_error"}
			close(m.checked)
			m.mu.Unlock()
		}()
		for ctx.Err() == nil {
			m.mu.Lock()
			m.scanning = true
			select {
			case <-m.wake:
			default:
			}
			m.mu.Unlock()
			started := time.Now()
			check, cancel := context.WithTimeout(ctx, m.timeLimit)
			c, err := m.provider.Check(check)
			if check.Err() != nil {
				err = check.Err()
			}
			cancel()
			m.mu.Lock()
			if err != nil {
				m.status = failureStatus(err)
			} else {
				m.status = Status{Valid: true, State: "active", LicenseID: c.LicenseID, Customer: c.Customer, IssuedAt: &c.IssuedAt, ExpiresAt: c.ExpiresAt}
				if kind, ok := m.provider.(interface{ KeyType() string }); ok {
					m.status.KeyType = kind.KeyType()
					m.status.USBConnected = m.status.KeyType == "USB"
				}
				m.lastSuccess = time.Now()
			}
			m.scanning = false
			close(m.checked)
			m.checked = make(chan struct{})
			m.mu.Unlock()

			// Even repeated clicks cannot force a tight loop. Keep a short idle
			// period after slow scans and measure the normal cadence start-to-start.
			timer := time.NewTimer(min(m.interval, 800*time.Millisecond))
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-timer.C:
			}
			timer = time.NewTimer(m.interval - time.Since(started))
			select {
			case <-ctx.Done():
				timer.Stop()
				return
			case <-m.wake:
				timer.Stop()
			case <-timer.C:
			}
		}
	})
}

func (m *Manager) recheck(ctx context.Context) {
	m.mu.Lock()
	done := m.checked
	if !m.scanning {
		select {
		case m.wake <- struct{}{}:
		default:
		}
	}
	m.mu.Unlock()
	select {
	case <-ctx.Done():
	case <-done:
	}
}

func (m *Manager) Status() Status {
	m.mu.RLock()
	defer m.mu.RUnlock()
	now := time.Now()
	if m.status.Valid {
		if m.status.ExpiresAt != nil && !now.Before(*m.status.ExpiresAt) {
			return failureStatus(errExpired)
		}
		if now.Sub(m.lastSuccess) > m.maxAge {
			return Status{State: "verification_error"}
		}
	}
	return m.status
}

// Only the local desktop bridge needs identity fields. Never expose the
// serial, fingerprint, raw claims, signature or internal diagnostic errors.
func desktopRequest(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	return err == nil && net.ParseIP(host).IsLoopback() && r.Header.Get("Origin") == "" && r.Header.Get("X-Axon-Desktop") == "1"
}

// Admission only. An in-flight handler keeps its transaction on removal.
func (m *Manager) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		local := desktopRequest(r)
		status := r.URL.Path == "/license/status" && r.Method == http.MethodGet
		retry := r.URL.Path == "/license/recheck" && r.Method == http.MethodPost && local
		if status || retry {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Cache-Control", "no-store")
			if retry {
				ctx, cancel := context.WithTimeout(r.Context(), m.timeLimit+time.Second)
				defer cancel()
				m.recheck(ctx)
				if ctx.Err() != nil {
					w.WriteHeader(http.StatusServiceUnavailable)
					return
				}
			}
			s := m.Status()
			if !local {
				s = Status{State: s.State, Valid: s.Valid, USBConnected: s.USBConnected}
			}
			_ = json.NewEncoder(w).Encode(s)
			return
		}
		if !m.Status().Valid {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Cache-Control", "no-store")
			w.WriteHeader(http.StatusLocked)
			_ = json.NewEncoder(w).Encode(map[string]string{"code": "LICENSE_REQUIRED", "message": "يلزم توصيل مفتاح ترخيص صالح لمتابعة العمل."})
			return
		}
		next.ServeHTTP(w, r)
	})
}
