package models

import "time"

type UserWarehouse struct {
	ID          int       `json:"id" db:"id"`
	UserID      int       `json:"user_id" db:"user_id"`
	WarehouseID int       `json:"warehouse_id" db:"warehouse_id"`
	CreatedAt   time.Time `json:"created_at" db:"created_at"`
}

// هيكل لنقل البيانات مع تفاصيل المخزن للفرونت إند
type UserWarehouseDetail struct {
	WarehouseID   int    `json:"warehouse_id"`
	WarehouseName string `json:"warehouse_name"`
	Code          *string `json:"code"`
	IsMain        bool   `json:"is_main"`
	HasAccess     bool   `json:"has_access"`
}