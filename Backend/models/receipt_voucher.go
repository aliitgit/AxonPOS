package models

import "time"

// ReceiptVoucher يمثل جدول سندات القبض dbo.receiptVouchers
type ReceiptVoucher struct {
	ID              int64      `gorm:"column:id;primaryKey;autoIncrement" json:"id"`
	VoucherNumber   string     `gorm:"column:voucher_number;type:nvarchar(50);not null" json:"voucher_number"`
	VoucherDate     string     `gorm:"column:voucher_date;type:date;not null" json:"voucher_date"`
	VoucherTime     string     `gorm:"column:voucher_time;type:time(0);not null" json:"voucher_time"`
	CustomerID      int        `gorm:"column:customer_id;not null" json:"customer_id"`
	CustomerName    string     `gorm:"-" json:"customer_name"`
	CustomerPhone   *string    `gorm:"-" json:"customer_phone,omitempty"`
	AccountID       *int       `gorm:"column:account_id" json:"account_id,omitempty"`
	LedgerEntryID   *int64     `gorm:"column:ledger_entry_id" json:"ledger_entry_id,omitempty"`
	PreviousBalance float64    `gorm:"column:previous_balance;type:decimal(18,4);not null" json:"previous_balance"`
	ReceivedAmount  float64    `gorm:"column:received_amount;type:decimal(18,4);not null" json:"received_amount"`
	RemainingBalance float64   `gorm:"column:remaining_balance;type:decimal(18,4);not null" json:"remaining_balance"`
	PaymentMethod   string     `gorm:"column:payment_method;type:nvarchar(30);not null" json:"payment_method"`
	Notes           *string    `gorm:"column:notes;type:nvarchar(500)" json:"notes,omitempty"`
	CollectedBy     *int       `gorm:"column:collected_by" json:"collected_by,omitempty"`
	CollectedByName *string    `gorm:"column:collected_by_name;type:nvarchar(150)" json:"collected_by_name,omitempty"`
	IsCancelled     bool       `gorm:"column:is_cancelled;default:0" json:"is_cancelled"`
	CancelledAt     *time.Time `gorm:"column:cancelled_at" json:"cancelled_at,omitempty"`
	CancelledBy     *int       `gorm:"column:cancelled_by" json:"cancelled_by,omitempty"`
	CancelReason    *string    `gorm:"column:cancel_reason;type:nvarchar(300)" json:"cancel_reason,omitempty"`
	CreatedAt       time.Time  `gorm:"column:created_at" json:"created_at"`
}

func (ReceiptVoucher) TableName() string {
	return "dbo.receiptVouchers"
}

// CreateReceiptVoucherRequest بيانات إنشاء سند قبض جديد
type CreateReceiptVoucherRequest struct {
	VoucherNumber  string  `json:"voucher_number"`
	VoucherDate    string  `json:"voucher_date"`
	CustomerID     int     `json:"customer_id"`
	ReceivedAmount float64 `json:"received_amount"`
	PaymentMethod  string  `json:"payment_method"`
	Notes          *string `json:"notes"`
}