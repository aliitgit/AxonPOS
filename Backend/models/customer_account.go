package models

import "time"

type CustomerAccount struct {
	ID             int        `gorm:"column:id;primaryKey;autoIncrement" json:"id"`
	CustomerID     int        `gorm:"column:customer_id;uniqueIndex;not null" json:"customer_id"`
	OpeningBalance float64    `gorm:"column:opening_balance;type:decimal(18,4);default:0" json:"opening_balance"`
	OpeningDate    time.Time  `gorm:"column:opening_date;type:date;not null" json:"opening_date"`
	CurrentBalance float64    `gorm:"column:current_balance;type:decimal(18,4);default:0" json:"current_balance"`
	CreditLimit    *float64   `gorm:"column:credit_limit;type:decimal(18,4)" json:"credit_limit"`
	IsActive       bool       `gorm:"column:is_active;default:true" json:"is_active"`
	CreatedAt      time.Time  `gorm:"column:created_at;type:datetime2(0);autoCreateTime" json:"created_at"`
}

func (CustomerAccount) TableName() string {
	return "dbo.customerAccounts"
}

type CustomerLedgerEntry struct {
	ID            int64     `gorm:"column:id;primaryKey;autoIncrement" json:"id"`
	AccountID     int       `gorm:"column:account_id;not null;index" json:"account_id"`
	CustomerID    int       `gorm:"column:customer_id;not null;index" json:"customer_id"`
	EntryDate     time.Time `gorm:"column:entry_date;type:date;not null" json:"entry_date"`
	EntryType     string    `gorm:"column:entry_type;type:varchar(20);not null" json:"entry_type"` // OPENING | SALE | SALE_EDIT | SALE_DELETE | ADJUSTMENT
	SaleID        *int      `gorm:"column:sale_id;index" json:"sale_id"`
	InvoiceNumber *string   `gorm:"column:invoice_number;type:nvarchar(50)" json:"invoice_number"`
	Debit         float64   `gorm:"column:debit;type:decimal(18,4);default:0" json:"debit"`
	Credit        float64   `gorm:"column:credit;type:decimal(18,4);default:0" json:"credit"`
	BalanceBefore float64   `gorm:"column:balance_before;type:decimal(18,4);not null" json:"balance_before"`
	BalanceAfter  float64   `gorm:"column:balance_after;type:decimal(18,4);not null" json:"balance_after"`
	Notes         *string   `gorm:"column:notes;type:nvarchar(300)" json:"notes"`
	CreatedBy     *int      `gorm:"column:created_by" json:"created_by"`
	CreatedAt     time.Time `gorm:"column:created_at;type:datetime2(0);autoCreateTime" json:"created_at"`
}

func (CustomerLedgerEntry) TableName() string {
	return "dbo.customerLedger"
}