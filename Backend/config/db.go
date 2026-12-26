package config

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	mssql "github.com/microsoft/go-mssqldb"
)

// DatabaseName is the effective target for both the connection and first-run checks.
func DatabaseName() string {
	if name := strings.TrimSpace(os.Getenv("DB_NAME")); name != "" {
		return name
	}
	return "CasherDB"
}

func InitDB(ctx context.Context) (*sql.DB, error) {
	server := getEnv("DB_SERVER", "localhost")
	port := getEnv("DB_PORT", "") // يفضل تركه فارغاً افتراضياً لدعم SQLEXPRESS
	user := getEnv("DB_USER", "")
	password, err := DBPassword()
	if err != nil {
		return nil, err
	}
	host, instance, _ := strings.Cut(server, "\\")
	if strings.ContainsAny(host, "/@?#;") || host == "" {
		return nil, fmt.Errorf("invalid database host")
	}
	if port != "" {
		n, e := strconv.ParseUint(port, 10, 16)
		if e != nil || n == 0 {
			return nil, fmt.Errorf("invalid database port")
		}
		host += ":" + port
	}
	dsn := url.URL{Scheme: "sqlserver", Host: host, Path: instance}
	q := url.Values{"database": {DatabaseName()}, "connection timeout": {"15"}}
	if password == "" {
		q.Set("trusted_connection", "yes")
	} else {
		if user == "" {
			return nil, fmt.Errorf("database user required for SQL authentication")
		}
		dsn.User = url.UserPassword(user, password)
	}
	switch getEnv("DB_TLS", "compatible") {
	case "compatible":
		q.Set("encrypt", "disable")
	case "verify":
		q.Set("encrypt", "true")
		q.Set("TrustServerCertificate", "false")
	default:
		return nil, fmt.Errorf("invalid DB_TLS")
	}
	dsn.RawQuery = q.Encode()
	db, err := sql.Open("sqlserver", dsn.String())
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

	return db, nil
}

func getEnv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok {
		return value
	}
	return fallback
}

// Only non-secret connection metadata is sent to the parent process.
func ConnectionInfo() map[string]string {
	auth := "Windows"
	if os.Getenv("DB_PASSWORD_DPAPI") != "" || os.Getenv("DB_PASSWORD") != "" {
		auth = "SQL Server"
	}
	return map[string]string{"server": getEnv("DB_SERVER", "localhost"), "database": DatabaseName(),
		"auth": auth, "port": os.Getenv("DB_PORT"), "tls": getEnv("DB_TLS", "compatible")}
}

func ConnectionCode(err error) string {
	var server mssql.Error
	var dns *net.DNSError
	if errors.As(err, &dns) {
		return "hostname"
	}
	if errors.As(err, &server) {
		switch server.Number {
		case 18456, 18452:
			return "authentication"
		case 4060, 911:
			return "missing-db"
		case 229, 916:
			return "permissions"
		}
	}
	return "connection"
}
