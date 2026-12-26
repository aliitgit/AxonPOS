package models

// Item يمثل المادة الأساسية في النظام
type Item struct {
	Notes         *string         `json:"notes"`
	ID            int             `json:"id"`
	Name          string          `json:"name"`
	Code          string          `json:"code"`
	CategoryID    *int            `json:"category_id"`
	CategoryName  *string         `json:"category_name"`
	SupplierID    *int            `json:"supplier_id"`
	SupplierName  *string         `json:"supplier_name"`
	WarehouseID   *int            `json:"warehouse_id"`
	WarehouseName *string         `json:"warehouse_name"`
	IsActive      bool            `json:"is_active"`
	IsFavorite    bool            `json:"is_favorite"`
	IsDeleted     bool            `json:"is_deleted"`
	CreatedAt     string          `json:"created_at"`
	Codes         []ItemCode      `json:"codes,omitempty"`
	Packagings    []ItemPackaging `json:"packagings,omitempty"`
	Quantity      float64         `json:"quantity"` // الرصيد الفعلي بالوحدة الصغرى المطلقة (من WarehouseStocks)
}

// ItemCode يمثل الكود الخاص بالمادة (المحفوظ في جدول مستقل item_codes)
type ItemCode struct {
	ID        int    `json:"id"`
	ItemID    int    `json:"item_id"`
	CodeValue string `json:"code_value"`
	CodeType  string `json:"code_type"` // PRIMARY أو PACKAGING
}

// ItemPackaging يمثل تعبئة المادة (item_packagings)
type ItemPackaging struct {
	ID              int      `json:"id"`
	ItemID          int      `json:"item_id"`
	TierLevel       int      `json:"tier_level"` // 1: الكبرى، 2: الوسطى، 3: الصغرى
	UnitID          int      `json:"unit_id"`
	UnitName        string   `json:"unit_name,omitempty"` // كرتون، باكيت، قطعة...
	Factor          float64  `json:"factor"`              // مطلق: عدد القطع الصغرى في هذه التعبئة (كرتون=144، باكيت=12، قطعة=1)
	QtyPerParent    float64  `json:"qty_per_parent"`      // نسبي: عدد وحدات هذه التعبئة داخل التعبئة التي فوقها (للعرض والتعديل)
	PurchasePrice   float64  `json:"purchase_price"`
	CostPrice       float64  `json:"cost_price"` // يُحسب تلقائياً
	SellPrice       float64  `json:"sell_price"`
	Barcode         string   `json:"barcode"`
	Barcodes        []string `json:"barcodes"`
	IsDefaultSale   bool     `json:"is_default_sale"`
	OpeningQuantity float64  `json:"opening_quantity"` // الكمية الافتتاحية بوحدة هذه التعبئة (للعرض فقط)

	// يُحسب في الـ Backend عند جلب المواد (الرصيد الفعلي ÷ المعامل المطلق)، والواجهة تعرضه فقط دون أي حساب
	AvailableQuantity float64 `json:"available_quantity"` // الرصيد المتوفر بوحدات هذه التعبئة (أعداد صحيحة كاملة)
}

// CreateItemRequest هيكل البيانات القادمة من الـ Frontend عند إضافة أو تعديل مادة
type CreateItemRequest struct {
	Notes       *string        `json:"notes"`
	Name        string         `json:"name"`
	Code        string         `json:"code"`
	CategoryID  *int           `json:"category_id"`
	SupplierID  *int           `json:"supplier_id"`
	WarehouseID *int           `json:"warehouse_id"`
	IsActive    bool           `json:"is_active"`
	IsFavorite  bool           `json:"is_favorite"`
	Codes       []string       `json:"codes"`
	Packagings  []PackagingDTO `json:"packagings"`
	SetStock    *SetStockDTO   `json:"set_stock"` // تعديل الرصيد مباشرة عند التعديل فقط
}

// SetStockDTO يمثل الرصيد الجديد الكلي للمادة معبّراً عنه بوحدة تعبئة معيّنة
type SetStockDTO struct {
	PackagingID int     `json:"packaging_id"`
	Quantity    float64 `json:"quantity"`
}

// PackagingDTO لتمرير بيانات التعبئة من الواجهة إلى الـ Backend.
// الواجهة ترسل Factor نسبياً (كم وحدة من هذه التعبئة داخل التي فوقها)،
// والـ Backend يحوّله إلى مطلق عند الحفظ عبر normalizePackagings.
type PackagingDTO struct {
	ID              int      `json:"id"` // معرف التعبئة الموجودة (عند التعديل فقط)
	TierLevel       int      `json:"tier_level"`
	UnitID          int      `json:"unit_id"`
	UnitName        string   `json:"unit_name"`
	Factor          float64  `json:"factor"`
	QtyPerParent    float64  `json:"-"` // يُحسب في الـ Backend فقط
	PurchasePrice   float64  `json:"purchase_price"`
	SellPrice       float64  `json:"sell_price"`
	Barcode         string   `json:"barcode"`
	Barcodes        []string `json:"barcodes"`
	IsDefaultSale   bool     `json:"is_default_sale"`
	OpeningQuantity float64  `json:"opening_quantity"`
}
