package handlers

import (
	"bytes"
	"casher/config"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	_ "golang.org/x/image/webp"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"casher/models" // عدل مسار المشروع حسب الحاجة
)

const (
	defaultBackupJSON = `{"auto_backup":true,"interval_hours":24,"keep_last":10,"include_files":false,"remind_on_exit":true}`
	defaultPrintJSON  = `{"paper":"a4","show_logo":true,"show_banner":true,"show_phone":true,"show_address":true}`

	// الحد الأقصى لطول الصورة المخزنة (data URL) — الواجهة تضغط الصور قبل الإرسال
	maxImageDataLen = 2_000_000

	lastBackupLayout = "2006-01-02T15:04:05"
)

var (
	backupMu        sync.Mutex
	unsafeFileChars = regexp.MustCompile(`[^A-Za-z0-9_-]+`)
	appearanceSize  = regexp.MustCompile(`(?i)^([0-9]+(?:[.][0-9]+)?)(px|rem)$`)
	appearanceColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
)

func writeSettingsJSON(w http.ResponseWriter, status int, payload interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

// normalizeJSONObject: يتحقق أن النص JSON صالح، ويرجع القيمة الافتراضية إذا كان فارغاً.
func normalizeJSONObject(raw json.RawMessage, fallback string) (string, bool) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return fallback, true
	}
	if !json.Valid([]byte(trimmed)) {
		return "", false
	}
	return trimmed, true
}

func normalizeBackupJSON(raw json.RawMessage) (string, bool) {
	return normalizeJSONObject(raw, defaultBackupJSON)
}

// validateImageDataURL: يقبل فقط PNG / JPEG / WebP بصيغة base64 (لا SVG لتجنب XSS).
func validateImageDataURL(s string) bool {
	if s == "" {
		return true
	}
	if len(s) > maxImageDataLen {
		return false
	}
	for _, prefix := range []string{
		"data:image/png;base64,",
		"data:image/jpeg;base64,",
		"data:image/webp;base64,",
	} {
		if strings.HasPrefix(s, prefix) {
			data, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(s, prefix))
			if err != nil || "data:"+http.DetectContentType(data)+";base64," != prefix {
				return false
			}
			cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
			return err == nil && cfg.Width > 0 && cfg.Height > 0 && cfg.Width <= 8192 && cfg.Height <= 8192 && int64(cfg.Width)*int64(cfg.Height) <= 16000000
		}
	}
	return false
}

func ensureDefaultSettings(ctx context.Context, db *sql.DB) error {
	var exists int
	err := db.QueryRowContext(ctx, `SELECT TOP 1 id FROM dbo.SystemSettings ORDER BY id ASC`).Scan(&exists)
	if err == nil {
		return nil
	}
	if err != sql.ErrNoRows {
		return err
	}
	_, err = db.ExecContext(ctx, `
		INSERT INTO dbo.SystemSettings (
			project_name, phone_primary, phone_secondary, location_address,
			invoice_header, backup_path, backup_settings,
			font_size, font_family, theme_color,
			invoice_footer, logo_data, header_image, print_settings
		)
		SELECT
			N'اسم المشروع', N'', N'', N'',
			N'', N'C:\Backups\POS', @p1,
			N'14px', N'Cairo, Tahoma, sans-serif', N'#0f766e',
			N'', N'', N'', @p2
  WHERE NOT EXISTS(SELECT 1 FROM dbo.SystemSettings WITH(UPDLOCK,HOLDLOCK))`, defaultBackupJSON, defaultPrintJSON)
	return err
}

func getCurrentSettings(ctx context.Context, db *sql.DB) (models.SystemSettings, error) {
	var s models.SystemSettings
	var backupStr, printStr string
	var updatedBy sql.NullInt64
	var lastBackupAt sql.NullTime

	err := db.QueryRowContext(ctx, `
		SELECT TOP 1
			id,
			ISNULL(project_name, N''),
			ISNULL(phone_primary, N''),
			ISNULL(phone_secondary, N''),
			ISNULL(location_address, N''),
			ISNULL(invoice_header, N''),
			ISNULL(backup_path, N''),
			ISNULL(backup_settings, N'{}'),
			ISNULL(font_size, N'14px'),
			ISNULL(font_family, N'Cairo, Tahoma, sans-serif'),
			ISNULL(theme_color, N'#0f766e'),
			updated_at,
			updated_by,
			ISNULL(invoice_footer, N''),
			ISNULL(logo_data, N''),
			ISNULL(header_image, N''),
			ISNULL(print_settings, N'{}'),
			last_backup_at,
			ISNULL(last_backup_file, N'')
		FROM dbo.SystemSettings
		ORDER BY id ASC
	`).Scan(
		&s.ID,
		&s.ProjectName,
		&s.PhonePrimary,
		&s.PhoneSecondary,
		&s.LocationAddress,
		&s.InvoiceHeader,
		&s.BackupPath,
		&backupStr,
		&s.FontSize,
		&s.FontFamily,
		&s.ThemeColor,
		&s.UpdatedAt,
		&updatedBy,
		&s.InvoiceFooter,
		&s.LogoData,
		&s.HeaderImage,
		&printStr,
		&lastBackupAt,
		&s.LastBackupFile,
	)
	if err != nil {
		return s, err
	}

	if strings.TrimSpace(backupStr) == "" || !json.Valid([]byte(backupStr)) {
		backupStr = defaultBackupJSON
	}
	s.BackupSettings = json.RawMessage(backupStr)

	if strings.TrimSpace(printStr) == "" || !json.Valid([]byte(printStr)) {
		printStr = defaultPrintJSON
	}
	s.PrintSettings = json.RawMessage(printStr)

	if lastBackupAt.Valid {
		s.LastBackupAt = lastBackupAt.Time.Format(lastBackupLayout)
	}

	if updatedBy.Valid {
		uid := int(updatedBy.Int64)
		s.UpdatedBy = &uid
	}
	return s, nil
}

// GetSystemSettingsHandler: GET /api/settings
func GetSystemSettingsHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeSettingsJSON(w, http.StatusMethodNotAllowed, map[string]interface{}{
				"success": false,
				"message": "طريقة الطلب غير مدعومة",
			})
			return
		}

		if err := ensureDefaultSettings(r.Context(), db); err != nil {
			log.Printf("GetSystemSettings ensureDefault error: %T", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": "تعذر تهيئة إعدادات النظام.",
			})
			return
		}

		settings, err := getCurrentSettings(r.Context(), db)
		if err != nil {
			log.Printf("GetSystemSettings query error: %T", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": "تعذر جلب إعدادات النظام.",
			})
			return
		}

		if !grant(r, "MANAGE_SETTINGS") {
			settings.BackupSettings = nil
			settings.BackupPath = ""
			settings.LastBackupAt = ""
			settings.LastBackupFile = ""
		}
		writeSettingsJSON(w, http.StatusOK, map[string]interface{}{
			"success":        true,
			"settings":       settings,
			"setup_revision": setupRevision(settings),
		})
	}
}

// UpdateSystemAppearanceHandler saves only display preferences, even before project setup.
func UpdateSystemAppearanceHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPut {
			writeSettingsJSON(w, http.StatusMethodNotAllowed, map[string]any{"success": false, "message": "طريقة الطلب غير مدعومة"})
			return
		}

		var req struct {
			FontSize   string `json:"font_size"`
			FontFamily string `json:"font_family"`
			ThemeColor string `json:"theme_color"`
		}
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&req); err != nil || strings.TrimSpace(req.FontFamily) == "" ||
			!appearanceSize.MatchString(req.FontSize) || !strings.ContainsAny(req.FontSize, "123456789") ||
			!appearanceColor.MatchString(req.ThemeColor) {
			writeSettingsJSON(w, http.StatusBadRequest, map[string]any{"success": false, "message": "إعدادات المظهر غير صالحة."})
			return
		}

		var updatedBy any
		if uid, ok := r.Context().Value("user_id").(int); ok && uid > 0 {
			updatedBy = uid
		}
		err := ensureDefaultSettings(r.Context(), db)
		if err == nil {
			_, err = db.ExecContext(r.Context(), `
				UPDATE dbo.SystemSettings
				SET font_size = @p1, font_family = @p2, theme_color = @p3,
					updated_at = SYSDATETIME(), updated_by = @p4
				WHERE id = (SELECT TOP 1 id FROM dbo.SystemSettings ORDER BY id ASC)
			`, req.FontSize, strings.TrimSpace(req.FontFamily), req.ThemeColor, updatedBy)
		}
		if err != nil {
			log.Printf("UpdateSystemAppearance error: %T", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]any{"success": false, "message": "تعذر حفظ المظهر."})
			return
		}
		writeSettingsJSON(w, http.StatusOK, map[string]any{"success": true})
	}
}

// UpdateSystemSettingsHandler: PUT /api/settings
func UpdateSystemSettingsHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPut {
			writeSettingsJSON(w, http.StatusMethodNotAllowed, map[string]interface{}{
				"success": false,
				"message": "طريقة الطلب غير مدعومة",
			})
			return
		}

		// الصور تُرسل كـ data URL فنرفع حد الجسم قليلاً فوق حدّي الصورتين
		r.Body = http.MaxBytesReader(w, r.Body, 5<<20)

		var req models.UpdateSystemSettingsRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeSettingsJSON(w, http.StatusBadRequest, map[string]interface{}{
				"success": false,
				"message": "بيانات الإعدادات غير صالحة.",
			})
			return
		}

		projectName := strings.TrimSpace(req.ProjectName)
		if projectName == "" {
			writeSettingsJSON(w, http.StatusBadRequest, map[string]interface{}{
				"success": false,
				"message": "اسم المشروع مطلوب.",
			})
			return
		}

		if path := strings.TrimSpace(req.BackupPath); path != "" && !config.BackupPath(path, false) {
			saleJSONError(w, 400, "اختر مساراً آمناً للنسخ الاحتياطي.")
			return
		}
		backupJSON, ok := normalizeBackupJSON(req.BackupSettings)
		if !ok {
			writeSettingsJSON(w, http.StatusBadRequest, map[string]interface{}{
				"success": false,
				"message": "صيغة إعدادات النسخ الاحتياطي (JSON) غير صالحة.",
			})
			return
		}

		printJSON, ok := normalizeJSONObject(req.PrintSettings, defaultPrintJSON)
		if !ok {
			writeSettingsJSON(w, http.StatusBadRequest, map[string]interface{}{
				"success": false,
				"message": "صيغة إعدادات الطباعة (JSON) غير صالحة.",
			})
			return
		}

		if !validateImageDataURL(req.LogoData) {
			writeSettingsJSON(w, http.StatusBadRequest, map[string]interface{}{
				"success": false,
				"message": "صورة الشعار غير صالحة (PNG / JPG / WebP فقط وبحجم مناسب).",
			})
			return
		}
		if !validateImageDataURL(req.HeaderImage) {
			writeSettingsJSON(w, http.StatusBadRequest, map[string]interface{}{
				"success": false,
				"message": "صورة الهيدر غير صالحة (PNG / JPG / WebP فقط وبحجم مناسب).",
			})
			return
		}

		fontSize := strings.TrimSpace(req.FontSize)
		if fontSize == "" {
			fontSize = "14px"
		}
		fontFamily := strings.TrimSpace(req.FontFamily)
		if fontFamily == "" {
			fontFamily = "Cairo, Tahoma, sans-serif"
		}
		themeColor := strings.TrimSpace(req.ThemeColor)
		if themeColor == "" {
			themeColor = "#0f766e"
		}

		var updatedBy interface{}
		if uid, ok := r.Context().Value("user_id").(int); ok && uid > 0 {
			updatedBy = uid
		}

		if err := ensureDefaultSettings(r.Context(), db); err != nil {
			log.Printf("UpdateSystemSettings ensureDefault error: %T", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": "تعذر تهيئة إعدادات النظام.",
			})
			return
		}

		_, err := db.ExecContext(r.Context(), `
			UPDATE dbo.SystemSettings
			SET
				project_name     = @p1,
				phone_primary    = @p2,
				phone_secondary  = @p3,
				location_address = @p4,
				invoice_header   = @p5,
				backup_path      = @p6,
				backup_settings  = @p7,
				font_size        = @p8,
				font_family      = @p9,
				theme_color      = @p10,
				updated_at       = SYSDATETIME(),
				updated_by       = @p11,
				invoice_footer   = @p12,
				logo_data        = @p13,
				header_image     = @p14,
				print_settings   = @p15
			WHERE id = (SELECT TOP 1 id FROM dbo.SystemSettings ORDER BY id ASC)
		`,
			projectName,
			strings.TrimSpace(req.PhonePrimary),
			strings.TrimSpace(req.PhoneSecondary),
			strings.TrimSpace(req.LocationAddress),
			req.InvoiceHeader,
			strings.TrimSpace(req.BackupPath),
			backupJSON,
			fontSize,
			fontFamily,
			themeColor,
			updatedBy,
			strings.TrimSpace(req.InvoiceFooter),
			req.LogoData,
			req.HeaderImage,
			printJSON,
		)
		if err != nil {
			log.Printf("UpdateSystemSettings update error: %T", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": "فشل حفظ إعدادات النظام.",
			})
			return
		}

		updated, err := getCurrentSettings(r.Context(), db)
		if err != nil {
			writeSettingsJSON(w, http.StatusOK, map[string]interface{}{
				"success": true,
				"message": "تم حفظ الإعدادات بنجاح.",
			})
			return
		}

		writeSettingsJSON(w, http.StatusOK, map[string]interface{}{
			"success":  true,
			"message":  "تم حفظ الإعدادات بنجاح.",
			"settings": updated,
		})
	}
}

// ───────────────────────── النسخ الاحتياطي ─────────────────────────

// pruneOldBackups: يحذف أقدم ملفات .bak ويبقي آخر keep نسخة (يعمل فقط إذا كان المسار متاحاً لخادم Go).
func pruneOldBackups(dir, prefix string, keep int) int {
	if keep < 1 || !config.LocalBackupFolder(dir) {
		return 0
	}
	pattern := regexp.MustCompile("^" + regexp.QuoteMeta(prefix) + "_[0-9]{8}_[0-9]{6}_[a-f0-9]{24}[.]bak$")
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 0
	}
	var names []string
	for _, e := range entries {
		n := e.Name()
		if e.Type().IsRegular() && pattern.MatchString(n) {
			names = append(names, n)
		}
	}
	if len(names) <= keep {
		return 0
	}
	sort.Strings(names) // اسم الملف يحتوي الطابع الزمني فالترتيب الأبجدي = زمني
	removed := 0
	for _, n := range names[:len(names)-keep] {
		if err := os.Remove(filepath.Join(dir, n)); err != nil {
			log.Printf("backup prune failed: %T", err)
			continue
		}
		removed++
	}
	return removed
}

type backupResult struct {
	File      string
	FullPath  string
	SizeBytes int64
	Pruned    int
	At        string
}

// runDatabaseBackup: ينفذ BACKUP DATABASE إلى المسار المحفوظ في الإعدادات (وليس أي مسار يرسله العميل).
func runDatabaseBackup(ctx context.Context, db *sql.DB) (backupResult, error) {
	var res backupResult

	var backupPath, backupJSON string
	if err := db.QueryRowContext(ctx, `
		SELECT TOP 1 ISNULL(backup_path, N''), ISNULL(backup_settings, N'{}')
		FROM dbo.SystemSettings ORDER BY id ASC`).Scan(&backupPath, &backupJSON); err != nil {
		return res, fmt.Errorf("تعذر قراءة إعدادات النسخ الاحتياطي: %w", err)
	}

	return backupAt(ctx, db, backupPath, backupJSON, false)
}

// Setup verifies a new destination with a real COPY_ONLY backup before
// changing settings. It must not prune backups or affect differential bases.
func backupAt(ctx context.Context, db *sql.DB, backupPath, backupJSON string, verifyOnly bool) (backupResult, error) {
	var res backupResult
	backupPath = strings.TrimSpace(backupPath)
	if backupPath == "" {
		return res, errors.New("مسار النسخ الاحتياطي غير محدد. حدده من تاب النسخ الاحتياطي ثم احفظ الإعدادات.")
	}

	if !config.BackupPath(backupPath, false) {
		return res, errors.New("invalid backup directory")
	}
	var dbName, machine string
	if err := db.QueryRowContext(ctx, `SELECT DB_NAME(),CONVERT(nvarchar(128),SERVERPROPERTY('MachineName'))`).Scan(&dbName, &machine); err != nil || dbName == "" {
		return res, errors.New("database unavailable")
	}
	host, _ := os.Hostname()
	local := host != "" && strings.EqualFold(host, machine) && !strings.HasPrefix(backupPath, `\\`)
	if local {
		if !config.LocalBackupFolder(backupPath) {
			return res, errors.New("unsafe backup directory")
		}
		if err := os.MkdirAll(backupPath, 0700); err != nil {
			return res, err
		}
	}
	prefix := unsafeFileChars.ReplaceAllString(dbName, "_")
	var nonce [12]byte
	rand.Read(nonce[:])
	res.File = fmt.Sprintf("%s_%s_%x.bak", prefix, time.Now().Format("20060102_150405"), nonce)
	res.FullPath = filepath.Join(backupPath, res.File)
	if len(res.FullPath) > 259 {
		return res, errors.New("backup path too long")
	}
	command := `BACKUP DATABASE @p1 TO DISK=@p2 WITH NOINIT,CHECKSUM,STOP_ON_ERROR`
	if verifyOnly {
		command += ",COPY_ONLY"
	}
	if _, err := db.ExecContext(ctx, command, dbName, res.FullPath); err != nil {
		return res, err
	}
	if _, err := db.ExecContext(ctx, `RESTORE VERIFYONLY FROM DISK=@p1 WITH CHECKSUM,STOP_ON_ERROR`, res.FullPath); err != nil {
		return res, err
	}
	if local {
		if st, err := os.Lstat(res.FullPath); err == nil && st.Mode().IsRegular() {
			res.SizeBytes = st.Size()
		}
	}
	res.At = time.Now().Format(lastBackupLayout)
	if verifyOnly {
		return res, nil
	}

	if _, err := db.ExecContext(ctx, `
		UPDATE dbo.SystemSettings
		SET last_backup_at = SYSDATETIME(), last_backup_file = @p1
		WHERE id = (SELECT TOP 1 id FROM dbo.SystemSettings ORDER BY id ASC)`, res.FullPath); err != nil {
		log.Printf("runDatabaseBackup update last_backup: %T", err)
	}

	var bs struct {
		KeepLast int `json:"keep_last"`
	}
	_ = json.Unmarshal([]byte(backupJSON), &bs)
	if bs.KeepLast < 1 {
		bs.KeepLast = 10
	}
	if local {
		res.Pruned = pruneOldBackups(backupPath, prefix, bs.KeepLast)
	}

	return res, nil
}

// BackupNowHandler: POST /api/settings/backup-now
func BackupNowHandler(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeSettingsJSON(w, http.StatusMethodNotAllowed, map[string]interface{}{
				"success": false,
				"message": "طريقة الطلب غير مدعومة",
			})
			return
		}

		if !backupMu.TryLock() {
			writeSettingsJSON(w, http.StatusConflict, map[string]interface{}{
				"success": false,
				"message": "هناك عملية نسخ احتياطي جارية حالياً، انتظر حتى تنتهي.",
			})
			return
		}
		defer backupMu.Unlock()

		if err := ensureDefaultSettings(r.Context(), db); err != nil {
			log.Printf("BackupNow ensureDefault error: %T", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": "تعذر تهيئة إعدادات النظام.",
			})
			return
		}

		// context مستقل عن الطلب حتى لا تُقطع النسخة إذا أُغلقت نافذة العميل أثناءها
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
		defer cancel()

		res, err := runDatabaseBackup(ctx, db)
		if err != nil {
			log.Printf("BackupNow error: %T", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": "تعذر إنشاء النسخة الاحتياطية أو التحقق منها.",
			})
			return
		}

		writeSettingsJSON(w, http.StatusOK, map[string]interface{}{
			"success":        true,
			"message":        "تم إنشاء النسخة الاحتياطية بنجاح.",
			"file":           res.File,
			"path":           res.FullPath,
			"size_bytes":     res.SizeBytes,
			"pruned":         res.Pruned,
			"last_backup_at": res.At,
		})
	}
}

// ───────────────────────── اختيار المجلد (Windows) ─────────────────────────

func pickWindowsFolder(ctx context.Context, initialPath string) (string, error) {
	if !config.LocalBackupFolder(initialPath) {
		initialPath = ""
	}

	psScript := `
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'اختر مجلد حفظ النسخ الاحتياطي'
$dialog.ShowNewFolderButton = $true
if ($env:AXON_PICK_INITIAL -and (Test-Path -LiteralPath $env:AXON_PICK_INITIAL)) {
    $dialog.SelectedPath = $env:AXON_PICK_INITIAL
}
$topMost = New-Object System.Windows.Forms.Form
$topMost.TopMost = $true
$topMost.ShowInTaskbar = $false
$topMost.Size = New-Object System.Drawing.Size(0, 0)
$topMost.StartPosition = 'Manual'
$topMost.Location = New-Object System.Drawing.Point(-2000, -2000)
$topMost.Show()
$topMost.BringToFront()
$topMost.Activate()

$result = $dialog.ShowDialog($topMost)
$topMost.Close()
$topMost.Dispose()

if ($result -eq [System.Windows.Forms.DialogResult]::OK -and -not [string]::IsNullOrWhiteSpace($dialog.SelectedPath)) {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    Write-Output $dialog.SelectedPath.Trim()
}
`

	exe := filepath.Join(os.Getenv("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
	if !filepath.IsAbs(exe) {
		return "", errors.New("missing system path")
	}
	cmd := exec.CommandContext(ctx, exe, "-NoProfile", "-NonInteractive", "-STA", "-Command", psScript)
	cmd.Env = []string{"SystemRoot=" + os.Getenv("SystemRoot"), "TEMP=" + os.TempDir(), "AXON_PICK_INITIAL=" + initialPath}
	out, err := cmd.Output()
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(out)), nil
}

// PickBackupFolderHandler: GET /api/settings/pick-folder?initial_path=...
func PickBackupFolderHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeSettingsJSON(w, http.StatusMethodNotAllowed, map[string]interface{}{
				"success": false,
				"message": "طريقة الطلب غير مدعومة",
			})
			return
		}

		if runtime.GOOS != "windows" {
			writeSettingsJSON(w, http.StatusBadRequest, map[string]interface{}{
				"success": false,
				"message": "اختيار المجلدات تلقائياً مدعوم حالياً على نظام Windows.",
			})
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
		defer cancel()

		initialPath := r.URL.Query().Get("initial_path")
		selectedPath, err := pickWindowsFolder(ctx, initialPath)
		if err != nil {
			log.Printf("PickBackupFolder error: %T", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": "تعذر فتح نافذة اختيار المجلد على الجهاز.",
			})
			return
		}

		if selectedPath == "" {
			writeSettingsJSON(w, http.StatusOK, map[string]interface{}{
				"success":   true,
				"cancelled": true,
				"path":      "",
			})
			return
		}

		writeSettingsJSON(w, http.StatusOK, map[string]interface{}{
			"success":   true,
			"cancelled": false,
			"path":      selectedPath,
		})
	}
}
