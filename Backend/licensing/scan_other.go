//go:build !windows

package licensing

import (
	"context"
	"errors"
)

func ScanDrives(context.Context) ([]Drive, error) {
	return nil, errors.New("USB discovery is supported on Windows only")
}
