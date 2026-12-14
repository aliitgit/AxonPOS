package models

import "time"

// WarehouseStockCount يمثل صف جدول WarehouseStockCounts (حالة جرد مادة داخل مخزن)
type WarehouseStockCount struct {
	ID               int        `json:"id" db:"id"`
	WarehouseID      int        `json:"warehouse_id" db:"warehouse_id"`
	ItemID           int        `json:"item_id" db:"item_id"`
	IsCounted        bool       `json:"is_counted" db:"is_counted"`
	CountedQuantity  *float64   `json:"counted_quantity" db:"counted_quantity"`
	SystemQuantity   *float64   `json:"system_quantity" db:"system_quantity"`
	VarianceQuantity *float64   `json:"variance_quantity" db:"variance_quantity"`
	HighlightColor   string     `json:"highlight_color" db:"highlight_color"`
	Notes            *string    `json:"notes" db:"notes"`
	CountedBy        *int       `json:"counted_by" db:"counted_by"`
	CountedAt        *time.Time `json:"counted_at" db:"counted_at"`
	UpdatedAt        *time.Time `json:"updated_at" db:"updated_at"`
}

// StockCountItemRow صف المادة في صفحة الجرد.
// الكمية تُعرض بالتعبئة الكبرى (Tier1Whole + Tier1UnitName) مع باقي بالوحدة الصغرى (RemainderSmall + SmallUnitName)،
// والإجمالي بالوحدة الصغرى (SystemQuantity) كمرجع.
type StockCountItemRow struct {
	ItemID                int        `json:"item_id"`
	ItemName              string     `json:"item_name"`
	ItemCode              string     `json:"item_code"`
	Barcode               string     `json:"barcode"`
	CategoryID            *int       `json:"category_id"`
	CategoryName          string     `json:"category_name"`
	SupplierID            *int       `json:"supplier_id"`
	SupplierName          string     `json:"supplier_name"`
	IsActive              bool       `json:"is_active"`
	Tier1UnitName         string     `json:"tier1_unit_name"`
	Tier1Factor           float64    `json:"tier1_factor"`
	Tier1Quantity         float64    `json:"tier1_quantity"`  // الرصيد ÷ معامل الكبرى (عشري)
	Tier1Whole            float64    `json:"tier1_whole"`     // عدد الوحدات الكبرى الكاملة
	RemainderSmall        float64    `json:"remainder_small"` // الباقي بالوحدة الصغرى
	SmallUnitName         string     `json:"small_unit_name"`
	SystemQuantity        float64    `json:"system_quantity"`         // الرصيد الحالي بالوحدة الصغرى
	CountedQuantity       *float64   `json:"counted_quantity"`        // الكمية الفعلية المدخلة عند الجرد
	CountedSystemQuantity *float64   `json:"counted_system_quantity"` // رصيد النظام المحفوظ وقت الجرد
	VarianceQuantity      *float64   `json:"variance_quantity"`       // الفعلي - رصيد النظام وقت الجرد
	Notes                 *string    `json:"notes"`
	IsCounted             bool       `json:"is_counted"`
	HighlightColor        string     `json:"highlight_color"`
	CountedByName         *string    `json:"counted_by_name"`
	CountedAt             *time.Time `json:"counted_at"`
	UpdatedAt             *time.Time `json:"updated_at"`
}

// ToggleStockCountRequest طلب تعليم المادة أو إلغاء تعليمها
type ToggleStockCountRequest struct {
	WarehouseID     int      `json:"warehouse_id"`
	ItemID          int      `json:"item_id"`
	IsCounted       *bool    `json:"is_counted"`       // إذا لم يُرسل، تُعكس الحالة الحالية
	HighlightColor  string   `json:"highlight_color"`  // emerald | amber | sky | indigo
	CountedQuantity *float64 `json:"counted_quantity"` // الكمية الفعلية بالوحدة الصغرى
	Notes           *string  `json:"notes"`
}

// ResetStockCountsRequest طلب إلغاء تعليم مواد محددة أو مخزن كامل
type ResetStockCountsRequest struct {
	WarehouseID int   `json:"warehouse_id"`
	ItemIDs     []int `json:"item_ids"` // فارغ = كل مواد المخزن
}
