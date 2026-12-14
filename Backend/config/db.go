package config

import (
	"database/sql"
	"fmt"
	"log"
	"os"

	"github.com/joho/godotenv"
	_ "github.com/microsoft/go-mssqldb"
)

var DB *sql.DB

func InitDB() *sql.DB {
	err := godotenv.Load()
	if err != nil {
		log.Println("⚠️ لم يتم العثور على ملف .env، سيتم استخدام متغيرات البيئة الأساسية")
	}

	server := getEnv("DB_SERVER", "localhost")
	port := getEnv("DB_PORT", "1433")
	user := getEnv("DB_USER", "sa")
	password := getEnv("DB_PASSWORD", "")
	database := getEnv("DB_NAME", "CasherDB")

	var connString string
	// إذا كانت كلمة المرور فارغة، نجرب الاتصال الموثوق أو بدون باسورد صريح
	if password == "" {
		connString = fmt.Sprintf("server=%s;port=%s;database=%s;trusted_connection=yes;encrypt=disable",
			server, port, database)
	} else {
		connString = fmt.Sprintf("server=%s;port=%s;user id=%s;password=%s;database=%s;encrypt=disable",
			server, port, user, password, database)
	}

	db, err := sql.Open("sqlserver", connString)
	if err != nil {
		log.Fatalf("❌ فشل إعداد قاعدة البيانات: %v", err)
	}

	err = db.Ping()
	if err != nil {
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