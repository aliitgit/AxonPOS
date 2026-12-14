package models

import "time"

type Category struct {
    ID         int       `json:"id" db:"id"`
    Name       string    `json:"name" db:"name"`
    SortOrder  int       `json:"sort_order" db:"sort_order"`
    IsFavorite bool      `json:"is_favorite" db:"is_favorite"`
    Color      *string   `json:"color" db:"color"`           // يقبل NULL
    IsActive   bool      `json:"is_active" db:"is_active"`
    IsDeleted  bool      `json:"is_deleted" db:"is_deleted"`
    CreatedAt  time.Time `json:"created_at" db:"created_at"`
}