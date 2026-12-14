package models

import "time"

type Supplier struct {
    ID        int       `json:"id" db:"id"`
    Name      string    `json:"name" db:"name"`
    Phone     *string   `json:"phone" db:"phone"`       // يقبل NULL
    Address   *string   `json:"address" db:"address"`   // يقبل NULL
    IsActive  bool      `json:"is_active" db:"is_active"`
    IsDeleted bool      `json:"is_deleted" db:"is_deleted"`
    CreatedAt time.Time `json:"created_at" db:"created_at"`
}