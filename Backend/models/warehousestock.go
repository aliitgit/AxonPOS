package models

type WarehouseStock struct {
    ID              uint    `gorm:"primaryKey;column:id" json:"id"`
    WarehouseID     int     `gorm:"column:warehouse_id;not null" json:"warehouse_id"`
    ItemID          uint    `gorm:"column:item_id;not null" json:"item_id"`
    CurrentQuantity float64 `gorm:"column:current_quantity;type:decimal(18,4);not null" json:"current_quantity"`
}

// TableName يحدد اسم الجدول حصرياً في قاعدة البيانات
func (WarehouseStock) TableName() string {
    return "WarehouseStocks"
}