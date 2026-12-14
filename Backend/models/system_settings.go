package models

import (
	"encoding/json"
	"time"
)

type BackupSettings struct {
	AutoBackup    bool `json:"auto_backup"`
	IntervalHours int  `json:"interval_hours"`
	KeepLast      int  `json:"keep_last"`
	IncludeFiles  bool `json:"include_files"`
	RemindOnExit  bool `json:"remind_on_exit"`
}

type SystemSettings struct {
	ID              int             `json:"id"`
	ProjectName     string          `json:"project_name"`
	PhonePrimary    string          `json:"phone_primary"`
	PhoneSecondary  string          `json:"phone_secondary"`
	LocationAddress string          `json:"location_address"`
	InvoiceHeader   string          `json:"invoice_header"`
	InvoiceFooter   string          `json:"invoice_footer"`
	LogoData        string          `json:"logo_data"`
	HeaderImage     string          `json:"header_image"`
	PrintSettings   json.RawMessage `json:"print_settings"`
	BackupPath      string          `json:"backup_path"`
	BackupSettings  json.RawMessage `json:"backup_settings"`
	LastBackupAt    string          `json:"last_backup_at"` // بصيغة 2006-01-02T15:04:05 بدون منطقة زمنية
	LastBackupFile  string          `json:"last_backup_file"`
	FontSize        string          `json:"font_size"`
	FontFamily      string          `json:"font_family"`
	ThemeColor      string          `json:"theme_color"`
	UpdatedAt       time.Time       `json:"updated_at"`
	UpdatedBy       *int            `json:"updated_by,omitempty"`
}

type UpdateSystemSettingsRequest struct {
	ProjectName     string          `json:"project_name"`
	PhonePrimary    string          `json:"phone_primary"`
	PhoneSecondary  string          `json:"phone_secondary"`
	LocationAddress string          `json:"location_address"`
	InvoiceHeader   string          `json:"invoice_header"`
	InvoiceFooter   string          `json:"invoice_footer"`
	LogoData        string          `json:"logo_data"`
	HeaderImage     string          `json:"header_image"`
	PrintSettings   json.RawMessage `json:"print_settings"`
	BackupPath      string          `json:"backup_path"`
	BackupSettings  json.RawMessage `json:"backup_settings"`
	FontSize        string          `json:"font_size"`
	FontFamily      string          `json:"font_family"`
	ThemeColor      string          `json:"theme_color"`
}