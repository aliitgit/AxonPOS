//go:build !windows

package config

import "errors"

func transform([]byte, bool) ([]byte, error) { return nil, errors.New("DPAPI requires Windows") }
