package handlers

import (
	"casher/config"
	"casher/models"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"
)

type setupIdentity struct {
	Name    string `json:"project_name"`
	Phone   string `json:"phone_primary"`
	Address string `json:"location_address"`
	Logo    string `json:"logo_data"`
}

type backupPlan struct {
	Auto  bool   `json:"auto_backup"`
	Clock string `json:"start_time"`
	Hours int    `json:"interval_hours"`
	Keep  int    `json:"keep_last"`
}

func (p backupPlan) valid() bool {
	_, err := time.Parse("15:04", p.Clock)
	return err == nil && len(p.Clock) == 5 && p.Hours >= 1 && p.Hours <= 720 && p.Keep >= 1 && p.Keep <= 200
}

// Existing datetime2(0) timestamps cannot distinguish edits within one second.
func setupRevision(s models.SystemSettings) string {
	raw, _ := json.Marshal(s)
	return fmt.Sprintf("%x", sha256.Sum256(raw))
}

// SetupSettings updates only the confirmed groups. Printing settings and workstation paths are excluded.
func SetupSettings(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Confirm  bool           `json:"confirm"`
			Revision string         `json:"revision"`
			Identity *setupIdentity `json:"identity"`
			Backup   *backupPlan    `json:"backup"`
			Path     string         `json:"path"`
		}
		dec := json.NewDecoder(r.Body)
		dec.DisallowUnknownFields()
		if r.Method != "PUT" || !grant(r, "MANAGE_SETTINGS") {
			saleJSONError(w, 403, "تحتاج إلى صلاحية إدارة الإعدادات.")
			return
		}
		if dec.Decode(&req) != nil || !req.Confirm || req.Identity == nil && req.Backup == nil {
			saleJSONError(w, 400, "أكّد التغييرات المطلوبة.")
			return
		}
		ctx := r.Context()
		s, err := getCurrentSettings(ctx, db)
		if err != nil || setupRevision(s) != req.Revision {
			saleJSONError(w, 409, "تغيّرت إعدادات المشروع. أعد تحميلها قبل الحفظ.")
			return
		}
		original := s
		if v := req.Identity; v != nil {
			v.Name = strings.TrimSpace(v.Name)
			if v.Name == "" || !fits(v.Name, 100) || !fits(v.Phone, 30) || !fits(v.Address, 200) || !validateImageDataURL(v.Logo) {
				saleJSONError(w, 400, "تحقق من بيانات المشروع وحجم الشعار.")
				return
			}
			s.ProjectName, s.PhonePrimary, s.LocationAddress, s.LogoData = v.Name, v.Phone, v.Address, v.Logo
		}
		var verified string
		if p := req.Backup; p != nil {
			if !p.valid() || !config.BackupPath(req.Path, false) {
				saleJSONError(w, 400, "تحقق من مسار النسخ والوقت والتكرار.")
				return
			}
			var options map[string]any
			if json.Unmarshal(s.BackupSettings, &options) != nil || options == nil {
				saleJSONError(w, 409, "راجع إعدادات النسخ الحالية.")
				return
			}
			options["start_time"], options["auto_backup"], options["interval_hours"], options["keep_last"] = p.Clock, p.Auto, p.Hours, p.Keep
			s.BackupSettings, _ = json.Marshal(options)
			if p.Auto || req.Path != s.BackupPath {
				if !backupMu.TryLock() {
					saleJSONError(w, 409, "نسخة احتياطية قيد التنفيذ.")
					return
				}
				defer backupMu.Unlock()
				result, e := backupAt(ctx, db, req.Path, "", true)
				if e != nil {
					saleJSONError(w, 400, "تعذّر إنشاء النسخة والتحقق منها. افحص مسار خادم SQL Server وصلاحية الكتابة والمساحة.")
					return
				}
				verified = result.FullPath
			}
			s.BackupPath = req.Path
		}
		uid, _ := r.Context().Value("user_id").(int)
		result, err := db.ExecContext(ctx, `UPDATE dbo.SystemSettings SET
   project_name=CASE WHEN @p11=1 THEN @p1 ELSE project_name END,
   phone_primary=CASE WHEN @p11=1 THEN @p2 ELSE phone_primary END,
   location_address=CASE WHEN @p11=1 THEN @p3 ELSE location_address END,
   logo_data=CASE WHEN @p11=1 THEN @p4 ELSE logo_data END,
   backup_path=CASE WHEN @p12=1 THEN @p5 ELSE backup_path END,
   backup_settings=CASE WHEN @p12=1 THEN @p6 ELSE backup_settings END,
   last_backup_at=CASE WHEN @p7<>N'' THEN SYSDATETIME() ELSE last_backup_at END,
   last_backup_file=CASE WHEN @p7<>N'' THEN @p7 ELSE last_backup_file END,
   updated_by=@p8,updated_at=SYSDATETIME()
   WHERE id=@p9 AND updated_at=@p10
   AND ISNULL(project_name,N'')=@p13 AND ISNULL(phone_primary,N'')=@p14
   AND ISNULL(location_address,N'')=@p15 AND ISNULL(logo_data,N'')=@p16
   AND ISNULL(backup_path,N'')=@p17 AND ISNULL(backup_settings,N'{}')=@p18`,
			s.ProjectName, s.PhonePrimary, s.LocationAddress, s.LogoData, s.BackupPath, string(s.BackupSettings), verified, uid, s.ID, s.UpdatedAt, req.Identity != nil, req.Backup != nil,
			original.ProjectName, original.PhonePrimary, original.LocationAddress, original.LogoData, original.BackupPath, string(original.BackupSettings))
		if err != nil {
			saleJSONError(w, 500, "تعذّر حفظ إعدادات المشروع.")
			return
		}
		if n, _ := result.RowsAffected(); n != 1 {
			saleJSONError(w, 409, "تغيّرت إعدادات المشروع. أعد تحميلها قبل الحفظ.")
			return
		}
		writeSettingsJSON(w, 200, map[string]any{"success": true, "verified": verified != ""})
	}
}

// The SQL server clock anchors the interval, including missed runs.
// Older settings do not have start_time and never opt in implicitly.
func (p backupPlan) due(now time.Time, last sql.NullTime) bool {
	if !p.Auto || !p.valid() {
		return false
	}
	clock, _ := time.Parse("15:04", p.Clock)
	anchor := time.Date(now.Year(), now.Month(), now.Day(), clock.Hour(), clock.Minute(), 0, 0, now.Location())
	if !last.Valid {
		return !now.Before(anchor)
	}
	period := time.Duration(p.Hours) * time.Hour
	first := time.Date(last.Time.Year(), last.Time.Month(), last.Time.Day(), clock.Hour(), clock.Minute(), 0, 0, now.Location())
	if first.After(last.Time) {
		return !now.Before(first)
	}
	next := first.Add((last.Time.Sub(first)/period + 1) * period)
	return !now.Before(next)
}

func RunBackupSchedule(ctx context.Context, db *sql.DB) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			tryScheduledBackup(ctx, db)
		}
	}
}

func scheduleDue(ctx context.Context, db *sql.DB) bool {
	var raw string
	var now time.Time
	var last sql.NullTime
	if db.QueryRowContext(ctx, `SELECT TOP 1 backup_settings,SYSDATETIME(),last_backup_at FROM dbo.SystemSettings ORDER BY id`).Scan(&raw, &now, &last) != nil {
		return false
	}
	var p backupPlan
	return json.Unmarshal([]byte(raw), &p) == nil && p.due(now, last)
}

func tryScheduledBackup(parent context.Context, db *sql.DB) {
	ctx, cancel := context.WithTimeout(parent, 15*time.Minute)
	defer cancel()
	if !scheduleDue(ctx, db) || !backupMu.TryLock() {
		return
	}
	defer backupMu.Unlock()
	// A transaction-owned lock is released even on cancellation. BACKUP itself
	// runs on a separate pooled connection outside the transaction.
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	var code int
	err = tx.QueryRowContext(ctx, `DECLARE @result int; EXEC @result=sp_getapplock @Resource='Axon:ScheduledBackup', @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=0; SELECT @result`).Scan(&code)
	if err != nil || code < 0 || !scheduleDue(ctx, db) {
		return
	}
	if _, err = runDatabaseBackup(ctx, db); err != nil {
		log.Printf("scheduled backup failed: %T", err)
	}
}
