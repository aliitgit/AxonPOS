package config

import (
	"crypto/rand"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

func SigningKey() ([]byte, error) {
	root, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	return signingKeyAt(filepath.Join(root, "Axon POS", "backend"))
}

func signingKeyAt(dir string) ([]byte, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	if info, err := os.Lstat(dir); err != nil || !info.IsDir() {
		return nil, errors.New("unsafe key directory")
	}
	name := filepath.Join(dir, "session-v2.key")
	_, err := os.Lstat(name)
	if os.IsNotExist(err) {
		key := make([]byte, 32)
		if _, err = rand.Read(key); err != nil {
			return nil, err
		}
		if runtime.GOOS == "windows" {
			key, err = transform(key, true)
			if err != nil {
				return nil, err
			}
		}
		file, err := os.CreateTemp(dir, ".secret-*")
		if err != nil {
			return nil, err
		}
		defer os.Remove(file.Name())
		_, err = file.Write(key)
		if err == nil {
			err = file.Sync()
		}
		closeErr := file.Close()
		if err != nil {
			return nil, err
		}
		if closeErr != nil {
			return nil, closeErr
		}
		// Atomic create without replacing a key produced by another instance.
		if err = os.Link(file.Name(), name); err != nil && !os.IsExist(err) {
			return nil, err
		}
	} else if err != nil {
		return nil, err
	}
	info, err := os.Lstat(name)
	if err != nil || !info.Mode().IsRegular() || info.Size() < 32 || info.Size() > 4096 || runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0 {
		return nil, errors.New("invalid session key file")
	}
	key, err := os.ReadFile(name)
	if err != nil {
		return nil, err
	}
	if runtime.GOOS == "windows" {
		key, err = transform(key, false)
	}
	if err != nil || len(key) != 32 {
		return nil, errors.New("cannot unlock session key")
	}
	return key, nil
}

func DBPassword() (string, error) {
	if value := os.Getenv("DB_PASSWORD_DPAPI"); value != "" {
		data, err := base64.StdEncoding.DecodeString(value)
		if err != nil || len(data) == 0 || len(data) > 8192 {
			return "", errors.New("invalid protected credential")
		}
		pass, err := transform(data, false)
		if err != nil || len(pass) == 0 || strings.ContainsRune(string(pass), 0) {
			return "", errors.New("cannot unlock database credential")
		}
		return string(pass), nil
	}
	return os.Getenv("DB_PASSWORD"), nil
}
