package main

import (
	"context"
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
	"casher/routes"

	"github.com/joho/godotenv"
	"github.com/rs/cors"
)

func main() {
	managed := flag.Bool("electron", false, "listen on loopback and shut down when the parent closes stdin")
	envFile := flag.String("env-file", "", "path to the persistent .env file")
	flag.Parse()

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
	defer cancel()
	if *managed {
		go func() {
			_, _ = io.Copy(io.Discard, os.Stdin)
			cancel()
		}()
	}

	if err := run(ctx, *managed, *envFile); err != nil && ctx.Err() == nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, managed bool, envFile string) error {
	if err := loadEnvironment(envFile); err != nil {
		return err
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	host := ""
	if managed {
		host = "127.0.0.1"
	}
	listener, err := net.Listen("tcp", net.JoinHostPort(host, port))
	if err != nil {
		return fmt.Errorf("listen for API: %w", err)
	}
	defer listener.Close()

	db, err := config.InitDB(ctx)
	if err != nil {
		return err
	}
	defer db.Close()
	if ctx.Err() != nil {
		return ctx.Err()
	}

	c := cors.New(cors.Options{
		AllowedOrigins:   []string{"*"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"*"},
		AllowCredentials: true,
	})
	server := &http.Server{Handler: c.Handler(routes.SetupRoutes(db))}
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
