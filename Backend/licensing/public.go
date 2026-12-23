package licensing

import (
	"crypto/ed25519"
	_ "embed"
)

// Replace public_key.txt with the PUBLIC key from your own keygen before building.
//
//go:embed public_key.txt
var embeddedPublicKey string

func EmbeddedPublicKey() (ed25519.PublicKey, error) { return DecodePublicKey(embeddedPublicKey) }
