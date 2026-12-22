package capgate

import (
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

const gatePort = 18901
const deadPort = 18902

var quiet = log.New(io.Discard, "", 0)

func TestMain(m *testing.M) {
	cli, _ := filepath.Abs("../../src/cli.js")
	cmd := exec.Command("bun", cli)
	cmd.Env = append(os.Environ(),
		"CAP_GATE_SECRET=test-secret-0123456789abcdef0123456789",
		"CAP_POLICY="+filepath.Join(filepath.Dir(cli), "../clients/test-policy.yaml"),
		fmt.Sprintf("BIND=127.0.0.1:%d", gatePort),
		"TARGET=http://127.0.0.1:9",
	)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err := cmd.Start(); err != nil {
		fmt.Println("start gate:", err)
		os.Exit(1)
	}
	stop := func() { syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL); cmd.Wait() }
	ready := false
	for i := 0; i < 100; i++ {
		if conn, err := net.Dial("tcp", fmt.Sprintf("127.0.0.1:%d", gatePort)); err == nil {
			conn.Close()
			ready = true
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if !ready {
		stop()
		fmt.Println("gate did not start")
		os.Exit(1)
	}
	code := m.Run()
	stop()
	os.Exit(code)
}

func app(o Options) *httptest.Server {
	o.Logger = quiet
	c := New(o)
	return httptest.NewServer(c.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, "app ok")
	})))
}

func live() *httptest.Server {
	return app(Options{GateURL: fmt.Sprintf("http://127.0.0.1:%d", gatePort)})
}

func get(t *testing.T, url string, headers map[string]string) (*http.Response, string) {
	req, _ := http.NewRequest(http.MethodGet, url, nil)
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultTransport.RoundTrip(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res, string(b)
}

func TestCurlReachesApp(t *testing.T) {
	s := live()
	defer s.Close()
	res, body := get(t, s.URL+"/", map[string]string{"User-Agent": "curl/8"})
	if res.StatusCode != 200 || body != "app ok" {
		t.Fatalf("got %d %q", res.StatusCode, body)
	}
}

func TestBrowserGetsChallenge(t *testing.T) {
	s := live()
	defer s.Close()
	res, body := get(t, s.URL+"/page?x=1", map[string]string{
		"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
		"Accept":     "text/html",
	})
	if res.StatusCode != 200 || res.Header.Get("X-Cap-Gate-Action") != "CHALLENGE" || res.Header.Get("X-Cap-Gate-Status") != "" || !strings.Contains(body, "<cap-widget") {
		t.Fatalf("got %d action=%q body has widget=%v", res.StatusCode, res.Header.Get("X-Cap-Gate-Action"), strings.Contains(body, "<cap-widget"))
	}
}

func TestHeadlessDenied(t *testing.T) {
	s := live()
	defer s.Close()
	res, _ := get(t, s.URL+"/", map[string]string{"User-Agent": "Mozilla/5.0 HeadlessChrome/131.0"})
	if res.StatusCode != 403 {
		t.Fatalf("got %d", res.StatusCode)
	}
}

func TestWidgetScriptProxied(t *testing.T) {
	s := live()
	defer s.Close()
	res, body := get(t, s.URL+"/.cap/cap.min.js", nil)
	if res.StatusCode != 200 || len(body) == 0 || body == "app ok" {
		t.Fatalf("got %d len=%d", res.StatusCode, len(body))
	}
}

func TestChallengePost(t *testing.T) {
	s := live()
	defer s.Close()
	res, err := http.Post(s.URL+"/.cap/api/challenge", "application/json", strings.NewReader("{}"))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	if !strings.Contains(res.Header.Get("Content-Type"), "json") || !strings.HasPrefix(strings.TrimSpace(string(b)), "{") {
		t.Fatalf("got %d %q %q", res.StatusCode, res.Header.Get("Content-Type"), b)
	}
}

func TestFailOpen(t *testing.T) {
	s := app(Options{GateURL: fmt.Sprintf("http://127.0.0.1:%d", deadPort)})
	defer s.Close()
	res, body := get(t, s.URL+"/", map[string]string{"User-Agent": "Mozilla/5.0 HeadlessChrome/131.0"})
	if res.StatusCode != 200 || body != "app ok" {
		t.Fatalf("got %d %q", res.StatusCode, body)
	}
}

func TestSkipIgnoresAmbiguousPaths(t *testing.T) {
	s := app(Options{GateURL: fmt.Sprintf("http://127.0.0.1:%d", deadPort), FailClosed: true, Skip: []string{"/healthz"}})
	defer s.Close()
	for path, want := range map[string]int{"/healthz": 200, "/healthz/../admin": 503, "/healthz/%2e%2e/admin": 503, "/healthz;/admin": 503, "/healthz//admin": 503} {
		res, _ := get(t, s.URL+path, map[string]string{"User-Agent": "curl/8"})
		if res.StatusCode != want {
			t.Fatalf("%s got %d, want %d", path, res.StatusCode, want)
		}
	}
}

func TestFailClosed(t *testing.T) {
	s := app(Options{GateURL: fmt.Sprintf("http://127.0.0.1:%d", deadPort), FailClosed: true})
	defer s.Close()
	res, _ := get(t, s.URL+"/", map[string]string{"User-Agent": "curl/8"})
	if res.StatusCode != 503 {
		t.Fatalf("got %d", res.StatusCode)
	}
}

func TestEnvDefaults(t *testing.T) {
	t.Setenv("CAP_GATE_URL", "http://gate.internal:1/")
	t.Setenv("CAP_GATE_PREFIX", "/gate")
	c := New(Options{})
	if c.gateURL != "http://gate.internal:1" || c.prefix != "/gate/" || c.timeout != 3*time.Second {
		t.Fatalf("got %q %q %v", c.gateURL, c.prefix, c.timeout)
	}
}

func recorder(seen chan<- http.Header) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen <- r.Header.Clone()
		w.Header().Set("X-Cap-Gate-Action", "ALLOW")
	}))
}

func TestForwardedHeadersReplaced(t *testing.T) {
	seen := make(chan http.Header, 1)
	gate := recorder(seen)
	defer gate.Close()
	s := app(Options{GateURL: gate.URL})
	defer s.Close()
	res, _ := get(t, s.URL+"/real?a=1", map[string]string{
		"User-Agent":         "curl/8",
		"X-Forwarded-Uri":    "/.well-known/x",
		"X-Forwarded-Method": "OPTIONS",
		"X-Forwarded-Host":   "evil.test",
		"X-Forwarded-Proto":  "https",
		"X-Forwarded-For":    "198.51.100.1",
		"X-Real-IP":          "198.51.100.1",
		"X-Original-Uri":     "/.well-known/x",
		"X-Cap-Inline":       "0",
		"X-Cap-Other":        "1",
	})
	if res.StatusCode != 200 {
		t.Fatalf("got %d", res.StatusCode)
	}
	h := <-seen
	want := map[string]string{
		"X-Forwarded-Uri":    "/real?a=1",
		"X-Forwarded-Method": "GET",
		"X-Forwarded-Host":   strings.TrimPrefix(s.URL, "http://"),
		"X-Forwarded-Proto":  "http",
		"X-Real-Ip":          "127.0.0.1",
		"X-Cap-Inline":       "1",
	}
	for k, v := range want {
		if got := h.Values(k); len(got) != 1 || got[0] != v {
			t.Errorf("%s = %q, want %q", k, got, v)
		}
	}
	for _, k := range []string{"X-Forwarded-For", "X-Original-Uri", "X-Cap-Other"} {
		if h.Get(k) != "" {
			t.Errorf("%s forwarded: %q", k, h.Get(k))
		}
	}
}

func TestBadHostRejected(t *testing.T) {
	s := live()
	defer s.Close()
	for _, host := range []string{"a@b", "evil.test/x", "evil.test?x"} {
		conn, err := net.Dial("tcp", strings.TrimPrefix(s.URL, "http://"))
		if err != nil {
			t.Fatal(err)
		}
		fmt.Fprintf(conn, "GET / HTTP/1.1\r\nHost: %s\r\nUser-Agent: curl/8\r\nConnection: close\r\n\r\n", host)
		line := make([]byte, 12)
		io.ReadFull(conn, line)
		conn.Close()
		if string(line) != "HTTP/1.1 400" {
			t.Fatalf("%q got %q", host, line)
		}
	}
}

func TestTrustedProxies(t *testing.T) {
	seen := make(chan http.Header, 1)
	gate := recorder(seen)
	defer gate.Close()
	s := app(Options{GateURL: gate.URL, TrustedProxies: []string{"127.0.0.0/8", "10.0.0.0/8"}})
	defer s.Close()
	get(t, s.URL+"/", map[string]string{"X-Forwarded-For": "1.1.1.1, 203.0.113.9, 10.0.0.2"})
	if ip := (<-seen).Get("X-Real-IP"); ip != "203.0.113.9" {
		t.Fatalf("got %q", ip)
	}
	untrusted := app(Options{GateURL: gate.URL})
	defer untrusted.Close()
	get(t, untrusted.URL+"/", map[string]string{"X-Forwarded-For": "203.0.113.9"})
	if ip := (<-seen).Get("X-Real-IP"); ip != "127.0.0.1" {
		t.Fatalf("got %q", ip)
	}
}

func TestTimeoutFailsClosed(t *testing.T) {
	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(2 * time.Second)
	}))
	defer slow.Close()
	s := app(Options{GateURL: slow.URL, Timeout: 200 * time.Millisecond})
	defer s.Close()
	res, _ := get(t, s.URL+"/", map[string]string{"User-Agent": "curl/8"})
	if res.StatusCode != 503 {
		t.Fatalf("got %d", res.StatusCode)
	}
}
