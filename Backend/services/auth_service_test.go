package services

import (
	"crypto/rand"
	"github.com/golang-jwt/jwt/v5"
	"strings"
	"testing"
	"time"
)

func TestJWTPolicy(t *testing.T) {
	old := signingKey
	t.Cleanup(func() { signingKey = old })
	signingKey = make([]byte, 32)
	rand.Read(signingKey)
	now := time.Now()
	c := Claims{UserID: 7, RegisteredClaims: jwt.RegisteredClaims{Issuer: issuer, Subject: "7", ID: strings.Repeat("a", 64), Audience: jwt.ClaimStrings{issuer}, IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(tokenTTL))}}
	check := func(method jwt.SigningMethod, valid bool) {
		t.Helper()
		raw, err := jwt.NewWithClaims(method, c).SignedString(signingKey)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = ParseToken(raw); (err == nil) != valid {
			t.Fatal("wrong token verdict")
		}
		if _, err = ParseToken(raw + "x"); err == nil {
			t.Fatal("modified token accepted")
		}
	}
	check(jwt.SigningMethodHS256, true)
	check(jwt.SigningMethodHS384, false)
	c.ExpiresAt = jwt.NewNumericDate(now.Add(-time.Minute))
	check(jwt.SigningMethodHS256, false)
	c.ExpiresAt = nil
	check(jwt.SigningMethodHS256, false)
	c.ExpiresAt = jwt.NewNumericDate(now.Add(time.Minute))
	c.Audience = nil
	check(jwt.SigningMethodHS256, false)
	if _, err := HashNewPassword("short"); err == nil {
		t.Fatal("weak password accepted")
	}
}
