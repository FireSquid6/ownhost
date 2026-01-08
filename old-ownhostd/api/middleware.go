package api

import (
	"log"
	"net/http"
	"time"
)

// responseWriter wraps http.ResponseWriter to capture status code
type responseWriter struct {
	http.ResponseWriter
	statusCode int
	bytes      int
}

func newResponseWriter(w http.ResponseWriter) *responseWriter {
	return &responseWriter{
		ResponseWriter: w,
		statusCode:     http.StatusOK,
	}
}

func (rw *responseWriter) WriteHeader(code int) {
	rw.statusCode = code
	rw.ResponseWriter.WriteHeader(code)
}

func (rw *responseWriter) Write(b []byte) (int, error) {
	n, err := rw.ResponseWriter.Write(b)
	rw.bytes += n
	return n, err
}

// Flush implements http.Flusher to support streaming responses
func (rw *responseWriter) Flush() {
	if flusher, ok := rw.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

// LoggingMiddleware logs all HTTP requests
func LoggingMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()

		// Log incoming request
		log.Printf("[HTTP] --> %s %s from %s", r.Method, r.URL.Path, r.RemoteAddr)

		// Log query parameters if present
		if len(r.URL.RawQuery) > 0 {
			log.Printf("[HTTP]     Query: %s", r.URL.RawQuery)
		}

		// Wrap response writer to capture status code
		rw := newResponseWriter(w)

		// Call the next handler
		next.ServeHTTP(rw, r)

		// Log response
		duration := time.Since(start)
		log.Printf("[HTTP] <-- %s %s - %d %s (%d bytes, %v)",
			r.Method,
			r.URL.Path,
			rw.statusCode,
			http.StatusText(rw.statusCode),
			rw.bytes,
			duration,
		)
	})
}
