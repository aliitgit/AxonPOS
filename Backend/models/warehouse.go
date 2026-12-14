package models

import "time"

type Warehouse struct {
	ID          int       `json:"id" db:"id"`
	Name        string    `json:"name" db:"name"`
	Code        *string   `json:"code" db:"code"`
	Address     *string   `json:"address" db:"address"`
	Phone       *string   `json:"phone" db:"phone"`
	ManagerName *string   `json:"manager_name" db:"manager_name"`
	IsMain      bool      `json:"is_main" db:"is_main"`
	IsActive    bool      `json:"is_active" db:"is_active"`
	IsDeleted   bool      `json:"is_deleted" db:"is_deleted"`
	CreatedAt   time.Time `json:"created_at" db:"created_at"`
}