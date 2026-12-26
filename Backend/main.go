package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"time"

	"casher/config"
	"casher/handlers"
	"casher/migrations"
	"casher/routes"
	"casher/services"
	"golang.org/x/term"

	"github.com/joho/godotenv"
	"github.com/rs/cors"
)

func main() {
	managed := flag.Bool("electron", false, "listen on loopback and shut down when the parent closes stdin")
	envFile := flag.String("env-file", "", "path to the persistent .env file")
	migrateOnly := flag.Bool("migrate-only", false, "run authorized schema migrations without starting the API")
	initAdmin := flag.String("init-admin", "", "initialize the first administrator on an explicitly named database, from a console")
	flag.Parse()
	if *initAdmin != "" && (*managed || *migrateOnly || !term.IsTerminal(int(os.Stdin.Fd()))) {
		log.Fatal("administrator initialization requires a separate interactive console")
	}

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
	defer cancel()
	if *managed {
		go func() {
			_, _ = io.Copy(io.Discard, os.Stdin)
			cancel()
		}()
	}

	if err := run(ctx, *managed, *envFile, *migrateOnly, *initAdmin); err != nil && ctx.Err() == nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, managed bool, envFile string, migrateOnly bool, initAdmin string) error {
	report := func(s migrations.Progress) {
		if managed {
			raw, _ := json.Marshal(s)
			fmt.Printf("AXON_MIGRATION=%s\n", raw)
		} else {
			log.Printf("schema %s %d/%d %s %s", s.Status, s.Done, s.Total, s.Current, s.Code)
		}
	}
	report(migrations.Progress{Status: "checking"})
	desktopToken := os.Getenv("AXON_DESKTOP_TOKEN")
	if err := loadEnvironment(envFile); err != nil || managed && len(desktopToken) < 32 {
		report(migrations.Progress{Status: "failed", Code: "config"})
		return errors.New("cannot load backend configuration")
	}

	allow := migrateOnly || os.Getenv("AXON_MIGRATE") == "1"
	if (allow || initAdmin != "") && os.Getenv("DB_NAME") == "" {
		report(migrations.Progress{Status: "failed", Code: "config"})
		return errors.New("set DB_NAME explicitly before authorizing migrations")
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	host := "127.0.0.1"
	if managed {
		info, _ := json.Marshal(config.ConnectionInfo())
		fmt.Printf("AXON_DATABASE=%s\n", info)
	}
	db, err := config.InitDB(ctx)
	if err != nil {
		report(migrations.Progress{Status: "failed", Code: config.ConnectionCode(err)})
		return errors.New("SQL Server connection failed. Check server, database and authentication")
	}
	defer db.Close()
	opts := migrations.Options{
		AppVersion: handlers.BackendVersion, Allow: allow,
		BackupDir: os.Getenv("AXON_MIGRATION_BACKUP_DIR"), Report: report,
	}
	if err = migrations.Run(ctx, db, opts); err != nil {
		return errors.New("database compatibility check failed")
	}
	if migrateOnly || ctx.Err() != nil {
		return ctx.Err()
	}
	if initAdmin != "" {
		fmt.Print("New administrator password (12+ characters): ")
		pass, err := term.ReadPassword(int(os.Stdin.Fd()))
		if err != nil {
			return errors.New("cannot read password")
		}
		defer clear(pass)
		if err = services.BootstrapAdmin(ctx, db, initAdmin, string(pass)); err != nil {
			return errors.New("administrator not created: check account, password and SQL permissions")
		}
		log.Print("initial administrator created")
		return nil
	}
	if err = services.InitializeAuth(); err != nil {
		report(migrations.Progress{Status: "failed", Code: "config"})
		return errors.New("cannot load protected session key")
	}
	if managed {
		// The first administrator can only be created by the existing interactive
		// --init-admin flow. Do not expose account information via HTTP.
		var count int
		if err := db.QueryRowContext(ctx, "SELECT COUNT(*) FROM dbo.Users WHERE role_id=1").Scan(&count); err == nil && count == 0 {
			fmt.Println("AXON_NO_ADMIN")
		}
	}
	handlers.SchemaVersion = migrations.Version()
	listener, err := net.Listen("tcp", net.JoinHostPort(host, port))
	if err != nil {
		report(migrations.Progress{Status: "failed", Code: "listen", Connected: true, Done: handlers.SchemaVersion, Total: handlers.SchemaVersion})
		return errors.New("cannot start API listener")
	}
	defer listener.Close()

	origins := []string{"http://localhost:3000", "http://127.0.0.1:3000"}
	if managed {
		origins = []string{"null"}
	}
	c := cors.New(cors.Options{
		AllowedOrigins: origins,
		AllowedMethods: []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders: []string{"Content-Type", "Authorization", "Idempotency-Key", "X-Axon-Client"},
		ExposedHeaders: []string{"X-Request-ID", "Retry-After"},
	})
	go handlers.RunBackupSchedule(ctx, db)
	server := &http.Server{Handler: routes.LocalOnly(c.Handler(routes.SetupRoutes(db)), managed, desktopToken), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 20 * time.Second, WriteTimeout: 16 * time.Minute, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32 << 10}
	serveErr := make(chan error, 1)
	go func() {
		serveErr <- server.Serve(listener)
	}()

	log.Printf("API listening on %s", listener.Addr())
	if managed {
		fmt.Printf("AXON_BACKEND_PORT=%d\n", listener.Addr().(*net.TCPAddr).Port)
	}

	select {
	case err := <-serveErr:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			log.Printf("Graceful shutdown: %v", err)
			_ = server.Close()
		}
		log.Print("API stopped")
	}

	return nil
}

func loadEnvironment(envFile string) error {
	if envFile == "" {
		executable, err := os.Executable()
		if err != nil {
			return fmt.Errorf("locate backend executable: %w", err)
		}
		envFile = filepath.Join(filepath.Dir(executable), ".env")
		err = readEnvironment(envFile)
		if !errors.Is(err, os.ErrNotExist) {
			return err
		}
		envFile = ".env" // Development with go run.
	}

	if err := readEnvironment(envFile); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			log.Print("Using environment variables and defaults")
			return nil
		}
		return fmt.Errorf("load .env at %s: %w", envFile, err)
	}
	return nil
}

func readEnvironment(file string) error {
	st, err := os.Lstat(file)
	if err != nil {
		return err
	}
	if !st.Mode().IsRegular() || st.Size() > 65536 {
		return errors.New("invalid configuration")
	}
	return godotenv.Load(file)
}
