package models

import "time"

// نموذج الدور (مدير أو مستخدم)
type Role struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`         // 'admin' أو 'user'
	DisplayName string `json:"display_name"` // 'مدير النظام' أو 'مستخدم عادي'
}

// نموذج الصلاحيات المتاحة في النظام
type Permission struct {
	ID          int     `json:"id"`
	Code        string  `json:"code"`        // مثل: 'manage_materials'
	Description *string `json:"description"` // استخدام Pointer لدعم القيم الفارغة NULL
}

// نموذج المستخدم الأساسي والمتوافق مع متطلبات النظام
type User struct {
	ID              int       `json:"id"`
	Username        string    `json:"username"`
	FullName        string    `json:"full_name"`
	PasswordHash    string    `json:"-"`
	Password        string    `json:"password,omitempty"` // 👈 أضف هذا الحقل لاستقبال الباسورد الخام
	RoleID          int       `json:"role_id"`            // تأكد أنها RoleID بحرف D كبير
	RoleName        string    `json:"role_name,omitempty"`
	IsActive        bool      `json:"is_active"`
	Image           *string   `json:"image"`
	IsDeleted       bool      `json:"is_deleted"`
	DefaultPassword string    `json:"default_password"`
	Permissions     []string  `json:"permissions,omitempty"`
	CreatedAt       time.Time `json:"created_at"`
}

// نموذج جدول سجل التتبع والمراقبة (Audit Trail) لتسجيل حركات المستخدمين
type AuditLog struct {
	ID        int64     `json:"id"`
	UserID    int       `json:"user_id"`              // المستخدم الذي قام بالحركة
	Action    string    `json:"action"`               // نوع الحركة (مثل: LOGIN, CREATE_MATERIAL)
	TableName string    `json:"table_name,omitempty"` // اسم الجدول المستهدف
	RecordID  *int      `json:"record_id,omitempty"`  // معرف السجل المتأثر
	Details   *string   `json:"details,omitempty"`    // تفاصيل إضافية ووصف الحركة
	CreatedAt time.Time `json:"created_at"`           // وقت حدوث الحركة
}
