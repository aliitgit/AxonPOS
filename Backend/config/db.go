package config

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"os"
	"time"

	_ "github.com/microsoft/go-mssqldb"
)

var DB *sql.DB

func InitDB(ctx context.Context) (*sql.DB, error) {
	server := getEnv("DB_SERVER", "localhost")
	port := getEnv("DB_PORT", "") // يفضل تركه فارغاً افتراضياً لدعم SQLEXPRESS
	user := getEnv("DB_USER", "sa")
	password := getEnv("DB_PASSWORD", "")
	database := getEnv("DB_NAME", "CasherDB")

	// بناء جزء السيرفر والبورت بمرونة
	serverPart := fmt.Sprintf("server=%s;", server)
	if port != "" {
		serverPart += fmt.Sprintf("port=%s;", port)
	}

	var connString string
	if password == "" {
		connString = fmt.Sprintf("%sdatabase=%s;trusted_connection=yes;encrypt=disable;connection timeout=15",
			serverPart, database)
	} else {
		connString = fmt.Sprintf("%suser id=%s;password=%s;database=%s;encrypt=disable;connection timeout=15",
			serverPart, user, password, database)
	}

	db, err := sql.Open("sqlserver", connString)
	if err != nil {
		return nil, fmt.Errorf("configure SQL Server: %w", err)
	}

	// ضبط إعدادات إدارة الاتصالات للاستقرار على المدى الطويل
	db.SetMaxOpenConns(25)
	db.SetMaxIdleConns(10)
	db.SetConnMaxLifetime(5 * time.Minute)

	pingCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err = db.PingContext(pingCtx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("connect to SQL Server: %w", err)
	}

	log.Print("Connected to SQL Server")
	DB = db
	return db, nil
}

func getEnv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok {
		return value
	}
	return fallback
}
