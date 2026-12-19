package handlers

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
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
			_, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(s, prefix))
			return err == nil
		}
	}
	return false
}

func ensureDefaultSettings(db *sql.DB) error {
	var exists int
	err := db.QueryRow(`SELECT TOP 1 id FROM dbo.SystemSettings ORDER BY id ASC`).Scan(&exists)
	if err == nil {
		return nil
	}
	if err != sql.ErrNoRows {
		return err
	}
	_, err = db.Exec(`
		INSERT INTO dbo.SystemSettings (
			project_name, phone_primary, phone_secondary, location_address,
			invoice_header, backup_path, backup_settings,
			font_size, font_family, theme_color,
			invoice_footer, logo_data, header_image, print_settings
		)
		VALUES (
			N'اسم المشروع', N'', N'', N'',
			N'', N'C:\Backups\POS', @p1,
			N'14px', N'Cairo, Tahoma, sans-serif', N'#0f766e',
			N'', N'', N'', @p2
		)`, defaultBackupJSON, defaultPrintJSON)
	return err
}

func getCurrentSettings(db *sql.DB) (models.SystemSettings, error) {
	var s models.SystemSettings
	var backupStr, printStr string
	var updatedBy sql.NullInt64
	var lastBackupAt sql.NullTime

	err := db.QueryRow(`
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

		if err := ensureDefaultSettings(db); err != nil {
			log.Printf("GetSystemSettings ensureDefault error: %v", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": "تعذر تهيئة إعدادات النظام.",
			})
			return
		}

		settings, err := getCurrentSettings(db)
		if err != nil {
			log.Printf("GetSystemSettings query error: %v", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": "تعذر جلب إعدادات النظام.",
			})
			return
		}

		writeSettingsJSON(w, http.StatusOK, map[string]interface{}{
			"success":  true,
			"settings": settings,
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
		err := ensureDefaultSettings(db)
		if err == nil {
			_, err = db.ExecContext(r.Context(), `
				UPDATE dbo.SystemSettings
				SET font_size = @p1, font_family = @p2, theme_color = @p3,
					updated_at = SYSDATETIME(), updated_by = @p4
				WHERE id = (SELECT TOP 1 id FROM dbo.SystemSettings ORDER BY id ASC)
			`, req.FontSize, strings.TrimSpace(req.FontFamily), req.ThemeColor, updatedBy)
		}
		if err != nil {
			log.Printf("UpdateSystemAppearance error: %v", err)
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

		if err := ensureDefaultSettings(db); err != nil {
			log.Printf("UpdateSystemSettings ensureDefault error: %v", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": "تعذر تهيئة إعدادات النظام.",
			})
			return
		}

		_, err := db.Exec(`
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
			log.Printf("UpdateSystemSettings update error: %v", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": "فشل حفظ إعدادات النظام.",
			})
			return
		}

		updated, err := getCurrentSettings(db)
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
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 0
	}
	var names []string
	for _, e := range entries {
		n := e.Name()
		if !e.IsDir() && strings.HasPrefix(n, prefix+"_") && strings.HasSuffix(strings.ToLower(n), ".bak") {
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
			log.Printf("pruneOldBackups remove %s: %v", n, err)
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

	backupPath = strings.TrimSpace(backupPath)
	if backupPath == "" {
		return res, errors.New("مسار النسخ الاحتياطي غير محدد. حدده من تاب النسخ الاحتياطي ثم احفظ الإعدادات.")
	}

	var dbName string
	if err := db.QueryRowContext(ctx, `SELECT DB_NAME()`).Scan(&dbName); err != nil || dbName == "" {
		return res, errors.New("تعذر تحديد اسم قاعدة البيانات.")
	}

	// محاولة إنشاء المجلد (تنجح فقط إذا كان المسار متاحاً لخادم Go نفسه)
	if err := os.MkdirAll(backupPath, 0o755); err != nil {
		log.Printf("runDatabaseBackup MkdirAll %q: %v", backupPath, err)
	}

	prefix := unsafeFileChars.ReplaceAllString(dbName, "_")
	res.File = fmt.Sprintf("%s_%s.bak", prefix, time.Now().Format("20060102_150405"))
	res.FullPath = filepath.Join(backupPath, res.File)

	// اسم قاعدة البيانات لا يقبل باراميتر، لذلك نهرّب ] بشكل صحيح
	quotedDB := "[" + strings.ReplaceAll(dbName, "]", "]]") + "]"
	if _, err := db.ExecContext(ctx,
		`BACKUP DATABASE `+quotedDB+` TO DISK = @p1 WITH INIT, CHECKSUM`, res.FullPath); err != nil {
		return res, fmt.Errorf("فشل النسخ الاحتياطي: %w", err)
	}

	if st, err := os.Stat(res.FullPath); err == nil {
		res.SizeBytes = st.Size()
	}
	res.At = time.Now().Format(lastBackupLayout)

	if _, err := db.ExecContext(ctx, `
		UPDATE dbo.SystemSettings
		SET last_backup_at = SYSDATETIME(), last_backup_file = @p1
		WHERE id = (SELECT TOP 1 id FROM dbo.SystemSettings ORDER BY id ASC)`, res.FullPath); err != nil {
		log.Printf("runDatabaseBackup update last_backup: %v", err)
	}

	var bs struct {
		KeepLast int `json:"keep_last"`
	}
	_ = json.Unmarshal([]byte(backupJSON), &bs)
	if bs.KeepLast < 1 {
		bs.KeepLast = 10
	}
	res.Pruned = pruneOldBackups(backupPath, prefix, bs.KeepLast)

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

		if err := ensureDefaultSettings(db); err != nil {
			log.Printf("BackupNow ensureDefault error: %v", err)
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
			log.Printf("BackupNow error: %v", err)
			writeSettingsJSON(w, http.StatusInternalServerError, map[string]interface{}{
				"success": false,
				"message": err.Error(),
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
	escapedInit := strings.ReplaceAll(strings.TrimSpace(initialPath), "'", "''")

	psScript := `
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'اختر مجلد حفظ النسخ الاحتياطي'
$dialog.ShowNewFolderButton = $true
`
	if escapedInit != "" {
		psScript += `
if (Test-Path -LiteralPath '` + escapedInit + `') {
    $dialog.SelectedPath = '` + escapedInit + `'
}
`
	}
	psScript += `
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

	cmd := exec.CommandContext(ctx, "powershell", "-NoProfile", "-NonInteractive", "-STA", "-Command", psScript)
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
			log.Printf("PickBackupFolder error: %v", err)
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
