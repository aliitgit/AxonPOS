package licensing

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"time"
)

var (
	errExpired     = errors.New("license expired")
	errMismatch    = errors.New("license belongs to another USB")
	errSignature   = errors.New("invalid license signature")
	errMissingUSB  = errors.New("no USB volume found")
	errMissingFile = errors.New("USB license file not found")
)

const Filename = "axon.license"
const maxLicenseSize = 16384
const Product = "AxonPOS"

type Claims struct {
	Version   int        `json:"version"`
	Product   string     `json:"product"`
	LicenseID string     `json:"license_id"`
	Customer  string     `json:"customer"`
	Device    string     `json:"device"`
	IssuedAt  time.Time  `json:"issued_at"`
	ExpiresAt *time.Time `json:"expires_at,omitempty"`
}
type envelope struct {
	Payload   string `json:"payload"`
	Signature string `json:"signature"`
}

type Drive struct {
	Root   string `json:"root"`
	Serial string `json:"serial"`
	Model  string `json:"model"`
}

// Disk serial is a weak prototype identifier, not a hardware security secret.
func (d Drive) Fingerprint() (string, error) {
	serial := strings.ToUpper(strings.TrimSpace(d.Serial))
	if serial == "" || serial == "UNKNOWN" || serial == "NONE" || serial == "N/A" || strings.Trim(serial, "0 ") == "" {
		return "", errors.New("USB disk has no usable serial")
	}
	model := strings.ToUpper(strings.Join(strings.Fields(d.Model), " "))
	sum := sha256.Sum256([]byte("AxonPOS/usb/v1\x00" + serial + "\x00" + model))
	return hex.EncodeToString(sum[:]), nil
}

func DecodePublicKey(s string) (ed25519.PublicKey, error) {
	b, err := base64.StdEncoding.DecodeString(strings.TrimSpace(s))
	if err != nil || len(b) != ed25519.PublicKeySize {
		return nil, errors.New("invalid or unconfigured license public key")
	}
	return ed25519.PublicKey(b), nil
}
func decodeStrict(b []byte, v any) error {
	d := json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		return err
	}
	if err := d.Decode(new(any)); err != io.EOF {
		return errors.New("unexpected trailing JSON")
	}
	return nil
}
func checkClaims(c Claims, now time.Time) error {
	if c.Version != 1 || c.Product != Product || strings.TrimSpace(c.LicenseID) == "" || strings.TrimSpace(c.Customer) == "" || len(c.Customer) > 300 || len(c.LicenseID) > 100 {
		return errors.New("invalid claims")
	}
	b, e := hex.DecodeString(c.Device)
	if e != nil || len(b) != 32 {
		return errors.New("invalid device binding")
	}
	if c.IssuedAt.IsZero() || now.Add(5*time.Minute).Before(c.IssuedAt) {
		return errors.New("invalid issue time")
	}
	if c.ExpiresAt != nil && (!c.ExpiresAt.After(c.IssuedAt) || !now.Before(*c.ExpiresAt)) {
		return errExpired
	}
	return nil
}
func Sign(c Claims, private ed25519.PrivateKey) ([]byte, error) {
	if len(private) != ed25519.PrivateKeySize {
		return nil, errors.New("invalid private key")
	}
	if err := checkClaims(c, time.Now()); err != nil {
		return nil, err
	}
	p, err := json.Marshal(c)
	if err != nil {
		return nil, err
	}
	return json.MarshalIndent(envelope{base64.StdEncoding.EncodeToString(p), base64.StdEncoding.EncodeToString(ed25519.Sign(private, p))}, "", "  ")
}
func Verify(raw []byte, pub ed25519.PublicKey, device string, now time.Time) (Claims, error) {
	var c Claims
	if len(raw) > maxLicenseSize || len(pub) != ed25519.PublicKeySize {
		return c, errors.New("invalid license or key")
	}
	var e envelope
	if err := decodeStrict(raw, &e); err != nil {
		return c, errSignature
	}
	p, err := base64.StdEncoding.Strict().DecodeString(e.Payload)
	if err != nil || base64.StdEncoding.EncodeToString(p) != e.Payload {
		return c, errSignature
	}
	sig, err := base64.StdEncoding.Strict().DecodeString(e.Signature)
	if err != nil || base64.StdEncoding.EncodeToString(sig) != e.Signature || !ed25519.Verify(pub, p, sig) {
		return c, errSignature
	}
	if err = decodeStrict(p, &c); err != nil {
		return Claims{}, err
	}
	if err = checkClaims(c, now); err != nil {
		return Claims{}, err
	}
	if c.Device != device {
		return Claims{}, errMismatch
	}
	return c, nil
}
