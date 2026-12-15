package config

import (
	"database/sql"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	"github.com/joho/godotenv"
	_ "github.com/microsoft/go-mssqldb"
)

var DB *sql.DB

func InitDB() *sql.DB {
	// تحديد مسار المجلد الذي يحتوي على ملف التشغيل (exe) لضمان إيجاد .env دائماً
	exePath, err := os.Executable()
	if err == nil {
		envPath := filepath.Join(filepath.Dir(exePath), ".env")
		if err := godotenv.Load(envPath); err != nil {
			// محاولة ثانية من المسار الحالي (مفيدة أثناء التطوير بـ go run)
			if err := godotenv.Load(); err != nil {
				log.Println("⚠️ لم يتم العثور على ملف .env، سيتم استخدام متغيرات البيئة الأساسية")
			}
		}
	}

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
		log.Fatalf("❌ فشل إعداد قاعدة البيانات: %v", err)
	}

	// ضبط إعدادات إدارة الاتصالات للاستقرار على المدى الطويل
	db.SetMaxOpenConns(25)
	db.SetMaxIdleConns(10)
	db.SetConnMaxLifetime(5 * time.Minute)

	if err = db.Ping(); err != nil {
		log.Fatalf("❌ فشل الاتصال بقاعدة البيانات: %v", err)
	}

	fmt.Println("✅ تم الاتصال بقاعدة البيانات بنجاح")
	DB = db
	return db
}

func getEnv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok {
		return value
	}
	return fallback
}