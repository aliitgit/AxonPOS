package migrations

import (
	"crypto/sha256"
	"embed"
	"fmt"
	"io/fs"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"
)

//go:embed sql
var scripts embed.FS

func Version() int {
	entries, _ := scripts.ReadDir("sql")
	return len(entries)
}

type migration struct {
	version               int
	name, checksum, batch string
}

var filename = regexp.MustCompile(`^([0-9]{3,})_([a-z][a-z0-9_]*)\.sql$`)

// Files are reviewed source code, not arbitrary user SQL. One batch per file.
// Conservative checks against accidental batch boundaries and transaction escapes.
var unsafeSQL = regexp.MustCompile(`(?im)^\s*GO\b|\b(DROP|TRUNCATE|DELETE|COMMIT|ROLLBACK|RESTORE|BACKUP|USE)\b|\bBEGIN\s+(DISTRIBUTED\s+)?TRAN(SACTION)?\b`)

func load(fsys fs.FS) ([]migration, error) {
	entries, err := fs.ReadDir(fsys, "sql")
	if err != nil {
		return nil, err
	}
	var list []migration
	for _, e := range entries {
		parts := filename.FindStringSubmatch(e.Name())
		if e.IsDir() || len(parts) != 3 || len(e.Name()) > 255 {
			return nil, fmt.Errorf("invalid migration filename: %q", e.Name())
		}
		v, err := strconv.Atoi(parts[1])
		if err != nil {
			return nil, err
		}
		raw, err := fs.ReadFile(fsys, "sql/"+e.Name())
		if err != nil {
			return nil, err
		}
		batch := string(raw)
		if !utf8.Valid(raw) || strings.HasPrefix(batch, "\uFEFF") || strings.TrimSpace(batch) == "" || unsafeSQL.MatchString(batch) {
			return nil, fmt.Errorf("invalid or unsafe SQL batch: %s", e.Name())
		}
		list = append(list, migration{v, e.Name(), fmt.Sprintf("%x", sha256.Sum256(raw)), batch})
	}
	sort.Slice(list, func(i, j int) bool { return list[i].version < list[j].version })
	if len(list) == 0 || list[0].name != "001_initial_baseline.sql" {
		return nil, fmt.Errorf("missing baseline")
	}
	for i, m := range list {
		if m.version != i+1 {
			return nil, fmt.Errorf("missing or duplicate migration at %d", i+1)
		}
	}
	return list, nil
}
