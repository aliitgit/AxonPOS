package config

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var drivePath = regexp.MustCompile(`(?i)^[a-z]:[\\/]`)
var reservedPath = regexp.MustCompile(`(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$`)

// Validate the SQL host's path lexically even when the server is remote.
// Only administrators can opt into a dedicated network share.
func BackupPath(dir string, administrative bool) bool {
	if len(dir) < 3 || len(dir) > 220 || strings.ContainsAny(dir, "\x00\r\n") {
		return false
	}
	normalized := strings.ReplaceAll(dir, `\`, "/")
	root := strings.TrimRight(strings.ReplaceAll(os.Getenv("AXON_BACKUP_ROOT"), `\`, "/"), "/")
	within := root != "" && strings.HasPrefix(strings.ToLower(strings.TrimRight(normalized, "/")+"/"), strings.ToLower(root+"/"))
	if !administrative && root != "" && !within {
		return false
	}
	switch {
	case drivePath.MatchString(dir):
		normalized = normalized[3:]
	case strings.HasPrefix(normalized, "//"):
		if !administrative && !within {
			return false
		}
		normalized = normalized[2:]
		if strings.Count(strings.TrimSuffix(normalized, "/"), "/") < 1 {
			return false
		}
	case administrative && strings.HasPrefix(normalized, "/"):
		normalized = normalized[1:]
	default:
		return false
	}
	for _, part := range strings.Split(strings.TrimRight(normalized, "/"), "/") {
		if part == "" || strings.ContainsAny(part, `<>:"|?*`) || strings.HasSuffix(part, ".") || strings.HasSuffix(part, " ") || reservedPath.MatchString(part) {
			return false
		}
	}
	return true
}

// Never create or prune through junctions. Remote server paths are never
// interpreted as paths on the workstation.
func LocalBackupFolder(dir string) bool {
	if !BackupPath(dir, false) || !drivePath.MatchString(dir) {
		return false
	}
	for p := filepath.Clean(dir); ; p = filepath.Dir(p) {
		st, err := os.Lstat(p)
		if err != nil && !os.IsNotExist(err) || err == nil && (!st.IsDir() || st.Mode()&os.ModeSymlink != 0) {
			return false
		}
		if p == filepath.Dir(p) {
			return true
		}
	}
}
