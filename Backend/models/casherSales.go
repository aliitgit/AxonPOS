package models

import (
	"time"
)

// CasherSale يمثل جدول رؤوس الفواتير والقوائم الرئيسية للمبيعات
type CasherSale struct {
	ID                uint       `gorm:"primaryKey;column:id" json:"id"`
	InvoiceNumber     string     `gorm:"column:invoice_number;type:nvarchar(50);not null" json:"invoice_number"`
	InvoiceDate       time.Time  `gorm:"column:invoice_date;type:date;not null" json:"invoice_date"`
	WarehouseID       int        `gorm:"column:warehouse_id;not null" json:"warehouse_id"`
	CustomerID        *int       `gorm:"column:customer_id" json:"customer_id"`
	PaymentMethod     string     `gorm:"column:payment_method;type:nvarchar(50);default:'cash'" json:"payment_method"`
	Subtotal          float64    `gorm:"column:subtotal;type:decimal(18,4);not null" json:"subtotal"`
	DiscountTotal     float64    `gorm:"column:discount_total;type:decimal(18,4);default:0" json:"discount_total"`
	TotalAmount       float64    `gorm:"column:total_amount;type:decimal(18,4);not null" json:"total_amount"`
	AmountReceived    float64    `gorm:"column:amount_received;type:decimal(18,4);default:0" json:"amount_received"`
	OutstandingAmount float64    `gorm:"column:outstanding_amount;type:decimal(18,4);default:0" json:"outstanding_amount"`
	Notes             *string    `gorm:"column:notes;type:nvarchar(max)" json:"notes"`
	CreatedBy         *int       `gorm:"column:created_by" json:"created_by"`
	CreatedAt         time.Time  `gorm:"column:created_at;autoCreateTime" json:"created_at"`
	UpdatedAt         *time.Time `gorm:"column:updated_at;autoUpdateTime" json:"updated_at"`

	// الحذف الناعم (Soft Delete)
	IsDeleted bool       `gorm:"column:is_deleted;default:0" json:"is_deleted"`
	DeletedAt *time.Time `gorm:"column:deleted_at" json:"deleted_at"`
	DeletedBy *int       `gorm:"column:deleted_by" json:"deleted_by"`

	// العلاقات (Relation) مع تفاصيل الفاتورة
	Items []CasherSaleItem `gorm:"foreignKey:SaleID;constraint:OnDelete:CASCADE;" json:"items"`
}

// TableName يحدد اسم الجدول حصرياً في قاعدة البيانات
func (CasherSale) TableName() string {
	return "casherSales"
}

// CasherSaleItem يمثل جدول تفاصيل الفاتورة (المواد المباعة)
type CasherSaleItem struct {
	ID              uint    `gorm:"primaryKey;column:id" json:"id"`
	SaleID          uint    `gorm:"column:sale_id;not null" json:"sale_id"`
	ItemID          int     `gorm:"column:item_id;not null" json:"item_id"`
	PackagingID     int     `gorm:"column:packaging_id;not null" json:"packaging_id"`
	PackagingFactor float64 `gorm:"column:packaging_factor;type:decimal(18,4);not null;default:1" json:"packaging_factor"`
	Quantity        float64 `gorm:"column:quantity;type:decimal(18,4);not null" json:"quantity"`
	UnitPrice       float64 `gorm:"column:unit_price;type:decimal(18,4);not null" json:"unit_price"`
	Discount        float64 `gorm:"column:discount;type:decimal(18,4);default:0" json:"discount"`
	LineTotal       float64 `gorm:"column:line_total;type:decimal(18,4);not null" json:"line_total"`
	Notes           *string `gorm:"column:notes;type:nvarchar(500)" json:"notes"`

	// الحذف الناعم للسطر
	IsDeleted bool       `gorm:"column:is_deleted;default:0" json:"is_deleted"`
	DeletedAt *time.Time `gorm:"column:deleted_at" json:"deleted_at"`
}

// TableName يحدد اسم الجدول حصرياً في قاعدة البيانات
func (CasherSaleItem) TableName() string {
	return "casherSaleItems"
}
