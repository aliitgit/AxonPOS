package handlers

import (
	"bytes"
	"casher/config"
	"casher/services"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

// This protocol is private to the managed child's stdin/stdout. No HTTP
// listener, SQL credentials, command-line password or alternate login.
type setupState struct {
	Ready     bool   `json:"ready"`
	Admin     bool   `json:"needsAdmin"`
	Project   bool   `json:"needsProject"`
	Warehouse bool   `json:"needsWarehouse"`
	Cash      bool   `json:"needsCash"`
	Allowed   bool   `json:"allowed"`
	Problem   string `json:"problem,omitempty"`
}
type initialProject struct {
	setupIdentity
	FontSize   string `json:"font_size"`
	FontFamily string `json:"font_family"`
	ThemeColor string `json:"theme_color"`
}

type workstationRequest struct {
	ID     int    `json:"id"`
	Action string `json:"action"`
	Admin  *struct {
		FullName string `json:"fullName"`
		Username string `json:"username"`
		Password string `json:"password"`
	} `json:"admin"`
	Identity  *initialProject `json:"identity"`
	Warehouse string          `json:"warehouse"`
	Plan      *backupPlan     `json:"plan"`
	Path      string          `json:"path"`
}

type setupReader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func inspectSetup(ctx context.Context, q setupReader) (setupState, error) {
	var s setupState
	var role, perms, admins, active, warehouses, usable, cash, cashValid, settings, owner int
	var name string
	err := q.QueryRowContext(ctx, `SELECT DB_NAME(),ISNULL(IS_MEMBER('db_owner'),0),
 (SELECT COUNT(*) FROM dbo.Roles WHERE name=N'admin' AND id=1),
 (SELECT COUNT(DISTINCT code) FROM dbo.Permissions WHERE code IN ('VIEW_POS','CREATE_SALE','MANAGE_SETTINGS','ADD_ITEMS','MANAGE_CUSTOMERS','MANAGE_WAREHOUSES')),
 (SELECT COUNT(*) FROM dbo.Users WHERE role_id=1),
 (SELECT COUNT(*) FROM dbo.Users WHERE role_id=1 AND is_active=1 AND is_deleted=0),
 (SELECT COUNT(*) FROM dbo.Warehouses),
 (SELECT COUNT(*) FROM dbo.Warehouses WHERE is_deleted=0 AND is_active=1),
 (SELECT COUNT(*) FROM dbo.Customers WHERE id=1),
 (SELECT COUNT(*) FROM dbo.Customers WHERE id=1 AND is_deleted=0 AND is_permanent=0),
 (SELECT COUNT(*) FROM dbo.SystemSettings)`).Scan(&name, &owner, &role, &perms, &admins, &active, &warehouses, &usable, &cash, &cashValid, &settings)
	if err != nil {
		return s, err
	}
	s.Admin = admins == 0
	s.Project = settings == 0
	s.Warehouse = warehouses == 0
	s.Cash = cash == 0
	switch {
	case role != 1 || perms != 6:
		s.Problem = "تحقق من الدور الإداري والصلاحيات الأساسية في قاعدة البيانات."
	case admins > 0 && active == 0:
		s.Problem = "يوجد حساب إدارة سابق غير متاح. راجع مسؤول المشروع لاستعادة الوصول."
	case warehouses > 0 && usable == 0:
		s.Problem = "المخازن الحالية غير نشطة. راجع مسؤول المشروع."
	case cash > 0 && cashValid == 0:
		s.Problem = "سجل الزبون النقدي محجوز لزبون آخر أو متوقف. لم نغيّر بياناته."
	}
	s.Ready = s.Problem == "" && !s.Admin && !s.Warehouse && !s.Cash && !s.Project
	if !s.Ready && s.Problem == "" {
		s.Problem = setupAccessProblem(name, owner)
		s.Allowed = s.Problem == ""
	}
	return s, nil
}

func setupAccessProblem(actual string, owner int) string {
	if !strings.EqualFold(config.DatabaseName(), actual) {
		return "قاعدة البيانات المتصلة لا تطابق إعدادات الاتصال. تحقق من اسم القاعدة ثم أعد تشغيل البرنامج."
	}
	if owner != 1 {
		return "حساب الاتصال الحالي لا يملك صلاحية db_owner على هذه القاعدة. أكمل الإعداد من جهاز الإدارة بحساب مخوّل ثم أعد اختبار الاتصال هنا."
	}
	return ""
}

func WorkstationCommand(parent context.Context, db *sql.DB, data []byte) []byte {
	var req workstationRequest
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	reply := func(s setupState, msg string) []byte {
		out, _ := json.Marshal(map[string]any{"id": req.ID, "setup": s, "error": msg})
		return out
	}
	if dec.Decode(&req) != nil || req.ID < 1 || (req.Action != "inspect" && req.Action != "provision") {
		return reply(setupState{}, "طلب إعداد غير صالح.")
	}
	ctx, cancel := context.WithTimeout(parent, 15*time.Minute)
	defer cancel()
	s, err := inspectSetup(ctx, db)
	if err != nil {
		return reply(s, "تعذّر فحص جداول المشروع وصلاحيات القراءة.")
	}
	if req.Action == "inspect" {
		return reply(s, "")
	}
	if s.Ready {
		return reply(s, "اكتملت التهيئة من محطة أخرى. أعد فحص الاتصال.")
	}
	if !s.Allowed {
		return reply(s, s.Problem)
	}
	if err = provision(ctx, db, req, s); err != nil {
		return reply(s, err.Error())
	}
	return reply(setupState{Ready: true}, "")
}

func provision(ctx context.Context, db *sql.DB, r workstationRequest, expected setupState) error {
	invalid := errors.New("تحقّق من البيانات المطلوبة ثم أعد المحاولة.")
	if expected.Admin != (r.Admin != nil) || expected.Project != (r.Identity != nil) || expected.Warehouse != (strings.TrimSpace(r.Warehouse) != "") || !fits(r.Warehouse, 150) {
		return invalid
	}
	if r.Identity != nil && (strings.TrimSpace(r.Identity.Name) == "" || !fits(r.Identity.Name, 100) || !fits(r.Identity.Phone, 30) || !fits(r.Identity.Address, 200) || !validateImageDataURL(r.Identity.Logo)) {
		return invalid
	}
	if p := r.Identity; p != nil {
		if !appearanceSize.MatchString(p.FontSize) || !strings.ContainsAny(p.FontSize, "123456789") || !appearanceColor.MatchString(p.ThemeColor) {
			return invalid
		}
		switch p.FontFamily {
		case "Cairo, Tahoma, sans-serif", "Tajawal, Tahoma, sans-serif", "IBM Plex Sans Arabic, Tahoma, sans-serif", "Noto Sans Arabic, Tahoma, sans-serif", "Tahoma, sans-serif", "Arial, sans-serif":
		default:
			return invalid
		}
	}
	if r.Plan != nil && (!expected.Project || !r.Plan.valid() || !config.BackupPath(r.Path, false)) {
		return invalid
	}
	// Serialize stations before checking again. A transaction-owned application
	// lock cannot survive rollback, disconnect or shutdown.
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelSerializable})
	if err != nil {
		return errors.New("تعذر فتح معاملة الإعداد.")
	}
	defer tx.Rollback()
	var code int
	if err = tx.QueryRowContext(ctx, `DECLARE @n int;EXEC @n=sp_getapplock @Resource='Axon:FirstRun',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=8000;SELECT @n`).Scan(&code); err != nil || code < 0 {
		return errors.New("محطة أخرى تنفذ الإعداد. أعد الفحص.")
	}
	actual, err := inspectSetup(ctx, tx)
	if err != nil || actual != expected || !actual.Allowed {
		return errors.New("تغيرت حالة المشروع. أعد فحص الاتصال.")
	}
	if r.Plan != nil {
		if !backupMu.TryLock() {
			return errors.New("انتظر انتهاء النسخة الحالية.")
		}
		defer backupMu.Unlock()
		// This COPY_ONLY probe verifies SQL Server access before any writes.
		// It must not count as a backup of the newly committed project.
		if _, err := backupAt(ctx, db, r.Path, "", true); err != nil {
			return errors.New("تعذّر إنشاء نسخة التحقق على خادم SQL Server. راجع المسار والصلاحيات.")
		}
	}
	if a := r.Admin; a != nil {
		if !fits(a.FullName, 100) || !fits(a.Username, 50) || services.InsertFirstAdmin(ctx, tx, a.Username, a.FullName, a.Password) != nil {
			return errors.New("تعذّر إنشاء المدير الأول. تحقق من الاسم وكلمة المرور والصلاحيات وأعد الفحص.")
		}
	}
	if actual.Warehouse {
		_, err = tx.ExecContext(ctx, `INSERT dbo.Warehouses(name,is_main,is_active,is_deleted) VALUES(@p1,1,1,0)`, strings.TrimSpace(r.Warehouse))
		if err != nil {
			return errors.New("تعذّر إنشاء المخزن الرئيسي.")
		}
	}
	if actual.Cash {
		// ID 1 is reserved by POS, vouchers and debt reports. Never overwrite an
		// occupied key or assume the IDENTITY counter is still at its initial seed.
		_, err = tx.ExecContext(ctx, `BEGIN TRY
    SET IDENTITY_INSERT dbo.Customers ON;
    INSERT dbo.Customers(id,name,is_permanent,is_deleted) VALUES(1,N'زبون نقدي',0,0);
    SET IDENTITY_INSERT dbo.Customers OFF;
  END TRY BEGIN CATCH
    SET IDENTITY_INSERT dbo.Customers OFF;
    THROW;
  END CATCH`)
		if err != nil {
			return errors.New("تعذّر تجهيز الزبون النقدي.")
		}
	}
	if p := r.Identity; p != nil {
		options := map[string]any{"auto_backup": false, "interval_hours": 24, "keep_last": 10, "remind_on_exit": true, "include_files": false}
		if plan := r.Plan; plan != nil {
			options["auto_backup"], options["interval_hours"], options["keep_last"], options["start_time"] = plan.Auto, plan.Hours, plan.Keep, plan.Clock
		} else {
			r.Path = ""
		}
		raw, _ := json.Marshal(options)
		_, err = tx.ExecContext(ctx, `INSERT dbo.SystemSettings(project_name,phone_primary,location_address,logo_data,backup_path,backup_settings,print_settings,font_size,font_family,theme_color)
    VALUES(@p1,@p2,@p3,@p4,@p5,@p6,@p7,@p8,@p9,@p10)`, strings.TrimSpace(p.Name), strings.TrimSpace(p.Phone), strings.TrimSpace(p.Address), p.Logo, r.Path, string(raw), defaultPrintJSON, p.FontSize, p.FontFamily, p.ThemeColor)
		if err != nil {
			return errors.New("تعذّر حفظ هوية المشروع.")
		}
	}
	result, err := inspectSetup(ctx, tx)
	if err != nil || !result.Ready {
		return errors.New("لم تجتز بيانات المشروع فحص الجاهزية.")
	}
	if err = tx.Commit(); err != nil {
		return errors.New("تعذر تأكيد الحفظ. أعد فحص الاتصال.")
	}
	return nil
}
