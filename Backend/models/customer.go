package models

import "time"

type Customer struct {
	ID          int       `json:"id" db:"id"`
	Name        string    `json:"name" db:"name"`
	Phone       *string   `json:"phone" db:"phone"`     // يقبل NULL
	Address     *string   `json:"address" db:"address"` // يقبل NULL
	IsPermanent bool      `json:"is_permanent" db:"is_permanent"`
	IsDeleted   bool      `json:"is_deleted" db:"is_deleted"`
	CreatedAt   time.Time `json:"created_at" db:"created_at"`
}