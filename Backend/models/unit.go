package models

import "time"

type Unit struct {
    ID        int       `json:"id" db:"id"`
    Name      string    `json:"name" db:"name"`
    IsDeleted bool      `json:"is_deleted" db:"is_deleted"`
    CreatedAt time.Time `json:"created_at" db:"created_at"`
}