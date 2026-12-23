//go:build windows

package licensing

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"syscall"
)

var driveRoot = regexp.MustCompile(`^[A-Za-z]:\\$`)

const scanScript = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$result = @(
 foreach ($disk in Get-CimInstance -ClassName Win32_DiskDrive) {
  if ($disk.InterfaceType -ne 'USB' -and $disk.PNPDeviceID -notlike 'USBSTOR\*') { continue }
  foreach ($part in Get-CimAssociatedInstance -InputObject $disk -Association Win32_DiskDriveToDiskPartition) {
   foreach ($volume in Get-CimAssociatedInstance -InputObject $part -Association Win32_LogicalDiskToPartition) {
    if ($volume.DeviceID -match '^[A-Za-z]:$') {
     [pscustomobject]@{root=($volume.DeviceID+'\');serial=[string]$disk.SerialNumber;model=[string]$disk.Model}
    }
   }
  }
 }
)
ConvertTo-Json -InputObject $result -Compress`

func ScanDrives(ctx context.Context) ([]Drive, error) {
	root := os.Getenv("SystemRoot")
	if root == "" {
		return nil, errors.New("Windows SystemRoot unavailable")
	}
	exe := filepath.Join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
	cmd := exec.CommandContext(ctx, exe, "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", scanScript)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	raw, err := cmd.Output()
	if err != nil {
		return nil, errors.New("Windows USB enumeration failed")
	}
	var drives []Drive
	if err = json.Unmarshal(raw, &drives); err != nil {
		return nil, errors.New("invalid USB enumeration response")
	}
	result := make([]Drive, 0, len(drives))
	for _, d := range drives {
		if driveRoot.MatchString(d.Root) {
			result = append(result, d)
		}
	}
	return result, nil
}
