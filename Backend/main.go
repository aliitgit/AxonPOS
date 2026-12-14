package main

import (
	"fmt"
	"log"
	"net/http"
	"os"

	"github.com/joho/godotenv"
	_ "github.com/microsoft/go-mssqldb"
	"github.com/rs/cors" // 👈 1. استيراد حزمة الـ CORS
	"golang.org/x/crypto/bcrypt"

	"casher/config"
	"casher/routes"
)

func main() {
	// 1. تحميل ملف المتغيرات البيئية .env
	err := godotenv.Load()
	if err != nil {
		log.Println("⚠️ تنبيه: لم يتم العثور على ملف .env، سيتم اعتماد القيم الافتراضية")
	}

	// 2. قراءة رابط الـ API الأساسي والبورت من الـ .env
	apiBase := os.Getenv("API_BASE")
	if apiBase == "" {
		apiBase = "/api/v1"
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	// 3. تهيئة الاتصال بقاعدة البيانات
	db := config.InitDB()
	defer db.Close()

	// 💡 4. سطر مؤقت لضمان تحديث كلمة مرور الـ admin بـ bcrypt صالح (123456)
	hashedPassword, _ := bcrypt.GenerateFromPassword([]byte("123"), bcrypt.DefaultCost)
	_, _ = db.Exec("UPDATE Users SET password_hash = @p1 WHERE username = 'admin'", string(hashedPassword))

	// 5. إعداد الـ Routes والـ Middlewares
	handler := routes.SetupRoutes(db)

	// 🛠️ 6. إعداد وتفعيل الـ CORS للسماح بالوصول من أي جهاز على الشبكة (مثل البورت 3000)
	c := cors.New(cors.Options{
		AllowedOrigins:   []string{"*"}, // السماح لكل الأجهزة والـ IPs أثناء التطوير الشبكي
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"*"},
		AllowCredentials: true,
	})

	// تغليف الـ handler بـ CORS middleware
	routerWithCORS := c.Handler(handler)

	fmt.Printf("🚀 [Casher Backend] يعمل الآن بنجاح!\n")
	fmt.Printf("🔗 الـ Base URL الخاص بالـ API هو: http://localhost:%s%s\n", port, apiBase)

	// 7. تشغيل السيرفر باستخدام الـ handler الجديد المحمل بالـ CORS
	err = http.ListenAndServe(":"+port, routerWithCORS)
	if err != nil {
		log.Fatalf("❌ فشل تشغيل السيرفر: %v\n", err)
	}
}