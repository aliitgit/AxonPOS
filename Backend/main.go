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
	"casher/licensing"
	"casher/migrations"
	"casher/routes"

	"github.com/joho/godotenv"
	"github.com/rs/cors"
)

func main() {
	managed := flag.Bool("electron", false, "listen on loopback and shut down when the parent closes stdin")
	envFile := flag.String("env-file", "", "path to the persistent .env file")
	migrateOnly := flag.Bool("migrate-only", false, "run authorized schema migrations without starting the API")
	flag.Parse()

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
	defer cancel()
	if *managed {
		go func() {
			_, _ = io.Copy(io.Discard, os.Stdin)
			cancel()
		}()
	}

	if err := run(ctx, *managed, *envFile, *migrateOnly); err != nil && ctx.Err() == nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, managed bool, envFile string, migrateOnly bool) error {
	report := func(s migrations.Progress) {
		if managed {
			raw, _ := json.Marshal(s)
			fmt.Printf("AXON_MIGRATION=%s\n", raw)
		} else {
			log.Printf("schema %s %d/%d %s %s", s.Status, s.Done, s.Total, s.Current, s.Code)
		}
	}
	report(migrations.Progress{Status: "checking"})
	if err := loadEnvironment(envFile); err != nil {
		report(migrations.Progress{Status: "failed", Code: "config"})
		return errors.New("cannot load backend configuration")
	}

	allow := migrateOnly || os.Getenv("AXON_MIGRATE") == "1"
	if allow && os.Getenv("DB_NAME") == "" {
		report(migrations.Progress{Status: "failed", Code: "config"})
		return errors.New("set DB_NAME explicitly before authorizing migrations")
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	host := ""
	if managed {
		host = "127.0.0.1"
	}
	// Explicit maintenance never serves HTTP. All interactive starts (including
	// go run) use the embedded key and start locked while discovery runs.
	var manager *licensing.Manager
	if !migrateOnly {
		pub, keyErr := licensing.EmbeddedPublicKey()
		if keyErr != nil {
			log.Print("License public key unavailable; business API locked")
		}
		manager = licensing.NewManager(licensing.USBProvider{PublicKey: pub})
		monitor, stop := context.WithCancel(ctx)
		done := make(chan struct{})
		go func() { defer close(done); manager.Run(monitor) }()
		defer func() { stop(); <-done }()
	}
	db, err := config.InitDB(ctx)
	if err != nil {
		report(migrations.Progress{Status: "failed", Code: "connection"})
		return errors.New("SQL Server connection failed. Check server, database and authentication")
	}
	defer db.Close()
	opts := migrations.Options{
		AppVersion: handlers.BackendVersion, Allow: allow,
		BackupDir: os.Getenv("AXON_MIGRATION_BACKUP_DIR"), Report: report,
	}
	if !migrateOnly {
		opts.CanUpgrade = func() bool { return manager.Status().Valid }
	}
	if err = migrations.Run(ctx, db, opts); err != nil {
		return errors.New("database compatibility check failed")
	}
	if migrateOnly || ctx.Err() != nil {
		return ctx.Err()
	}
	handlers.SchemaVersion = migrations.Version()
	listener, err := net.Listen("tcp", net.JoinHostPort(host, port))
	if err != nil {
		report(migrations.Progress{Status: "failed", Code: "listen", Connected: true, Done: handlers.SchemaVersion, Total: handlers.SchemaVersion})
		return errors.New("cannot start API listener")
	}
	defer listener.Close()

	c := cors.New(cors.Options{
		AllowedOrigins:   []string{"*"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"*"},
		AllowCredentials: true,
	})
	server := &http.Server{Handler: c.Handler(protectedAPI(manager, routes.SetupRoutes(db), handlers.ReadinessHandler(db))), ReadHeaderTimeout: 5 * time.Second}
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

func protectedAPI(manager *licensing.Manager, business, readiness http.Handler) http.Handler {
	protected := manager.Middleware(business)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/api/health" && !manager.Status().Valid {
			readiness.ServeHTTP(w, r)
			return
		}
		protected.ServeHTTP(w, r)
	})
}

func loadEnvironment(envFile string) error {
	if envFile == "" {
		executable, err := os.Executable()
		if err != nil {
			return fmt.Errorf("locate backend executable: %w", err)
		}
		envFile = filepath.Join(filepath.Dir(executable), ".env")
		err = godotenv.Load(envFile)
		if !errors.Is(err, os.ErrNotExist) {
			return err
		}
		envFile = ".env" // Development with go run.
	}

	if err := godotenv.Load(envFile); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			log.Printf("No .env at %s. Using environment variables and defaults.", envFile)
			return nil
		}
		return fmt.Errorf("load .env at %s: %w", envFile, err)
	}
	return nil
}
