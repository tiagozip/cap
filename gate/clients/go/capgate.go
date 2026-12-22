package capgate

import (
	"context"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"
)

type Options struct {
	GateURL    string
	Prefix     string
	Timeout    time.Duration
	FailClosed bool
	Skip       []string
	Logger     *log.Logger

	TrustedProxies []string
}

type Client struct {
	gateURL    string
	prefix     string
	timeout    time.Duration
	failClosed bool
	skip       []string
	logger     *log.Logger
	http       *http.Client
	trusted    []netip.Prefix
}

var validHost = regexp.MustCompile(`^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]+)?$`)

var ambiguous = regexp.MustCompile(`(?i)%(?:2f|5c|2e|3b)|\\|;|//|/\.{1,2}(?:/|$)`)

func New(o Options) *Client {
	c := &Client{
		gateURL:    o.GateURL,
		prefix:     o.Prefix,
		timeout:    o.Timeout,
		failClosed: o.FailClosed,
		skip:       o.Skip,
		logger:     o.Logger,
	}
	if c.gateURL == "" {
		c.gateURL = os.Getenv("CAP_GATE_URL")
	}
	if c.gateURL == "" {
		c.gateURL = "http://127.0.0.1:8923"
	}
	c.gateURL = strings.TrimRight(c.gateURL, "/")
	if c.prefix == "" {
		c.prefix = os.Getenv("CAP_GATE_PREFIX")
	}
	if c.prefix == "" {
		c.prefix = "/.cap/"
	}
	if !strings.HasPrefix(c.prefix, "/") {
		c.prefix = "/" + c.prefix
	}
	if !strings.HasSuffix(c.prefix, "/") {
		c.prefix += "/"
	}
	if c.timeout == 0 {
		c.timeout = 3 * time.Second
	}
	if c.logger == nil {
		c.logger = log.Default()
	}
	for _, p := range o.TrustedProxies {
		prefix, err := netip.ParsePrefix(p)
		if err != nil {
			addr, aerr := netip.ParseAddr(p)
			if aerr != nil {
				panic("capgate: invalid trusted proxy " + p)
			}
			prefix = netip.PrefixFrom(addr.Unmap(), addr.Unmap().BitLen())
		}
		c.trusted = append(c.trusted, prefix.Masked())
	}
	transport := &http.Transport{
		MaxIdleConns:        16,
		MaxIdleConnsPerHost: 16,
		IdleConnTimeout:     90 * time.Second,
		DisableCompression:  true,
	}
	c.http = &http.Client{
		Transport: transport,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	return c
}

func (c *Client) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for _, s := range c.skip {
			if strings.HasPrefix(r.URL.Path, s) && !ambiguous.MatchString(r.URL.EscapedPath()) {
				next.ServeHTTP(w, r)
				return
			}
		}
		if strings.HasPrefix(r.URL.Path, c.prefix) {
			c.proxy(w, r)
			return
		}
		c.check(w, r, next)
	})
}

func proto(r *http.Request) string {
	if r.TLS != nil {
		return "https"
	}
	return "http"
}

func forwardable(k string, keepRay bool) bool {
	k = strings.ToLower(k)
	if k == "connection" || k == "keep-alive" || k == "transfer-encoding" || k == "upgrade" || k == "te" || k == "trailer" || strings.HasPrefix(k, "proxy-") {
		return false
	}
	if k == "forwarded" || k == "x-real-ip" || strings.HasPrefix(k, "x-forwarded-") || strings.HasPrefix(k, "x-original-") {
		return false
	}
	return !strings.HasPrefix(k, "x-cap-") || (keepRay && k == "x-cap-ray")
}

func (c *Client) isTrusted(a netip.Addr) bool {
	for _, p := range c.trusted {
		if p.Contains(a.Unmap()) {
			return true
		}
	}
	return false
}

func (c *Client) clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	peer, err := netip.ParseAddr(host)
	if err != nil || !c.isTrusted(peer) {
		return host
	}
	ip := peer.Unmap()
	hops := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for i := len(hops) - 1; i >= 0; i-- {
		hop, err := netip.ParseAddr(strings.TrimSpace(hops[i]))
		if err != nil {
			break
		}
		ip = hop.Unmap()
		if !c.isTrusted(ip) {
			break
		}
	}
	return ip.String()
}

func timedOut(err error) bool {
	var netErr net.Error
	return errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout())
}

func connectFailed(err error) bool {
	if timedOut(err) {
		return false
	}
	var dnsErr *net.DNSError
	var opErr *net.OpError
	return errors.As(err, &dnsErr) ||
		(errors.As(err, &opErr) && opErr.Op == "dial") ||
		errors.Is(err, syscall.ECONNREFUSED) ||
		errors.Is(err, syscall.ECONNRESET)
}

func (c *Client) proxy(w http.ResponseWriter, r *http.Request) {
	if r.Host != "" && !validHost.MatchString(r.Host) {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), c.timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, r.Method, c.gateURL+r.URL.RequestURI(), r.Body)
	if err != nil {
		c.unreachable(w, r, nil, err)
		return
	}
	req.ContentLength = r.ContentLength
	for k, v := range r.Header {
		if forwardable(k, true) {
			req.Header[k] = v
		}
	}
	req.Host = r.Host
	req.Header.Set("X-Forwarded-Proto", proto(r))
	req.Header.Set("X-Forwarded-Host", r.Host)
	req.Header.Set("X-Real-IP", c.clientIP(r))
	res, err := c.http.Do(req)
	if err != nil {
		c.unreachable(w, r, nil, err)
		return
	}
	defer res.Body.Close()
	relay(w, res)
}

func (c *Client) check(w http.ResponseWriter, r *http.Request, next http.Handler) {
	if r.Host != "" && !validHost.MatchString(r.Host) {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), c.timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.gateURL+c.prefix+"check", nil)
	if err != nil {
		c.unreachable(w, r, next, err)
		return
	}
	for k, v := range r.Header {
		if forwardable(k, false) && k != "Content-Length" && k != "Content-Type" {
			req.Header[k] = v
		}
	}
	req.Header.Set("X-Cap-Inline", "1")
	req.Header.Set("X-Forwarded-Method", r.Method)
	req.Header.Set("X-Forwarded-Proto", proto(r))
	req.Header.Set("X-Forwarded-Host", r.Host)
	req.Header.Set("X-Forwarded-Uri", r.URL.RequestURI())
	req.Header.Set("X-Real-IP", c.clientIP(r))
	res, err := c.http.Do(req)
	if err != nil {
		c.unreachable(w, r, next, err)
		return
	}
	defer res.Body.Close()
	if strings.EqualFold(res.Header.Get("X-Cap-Gate-Action"), "ALLOW") {
		io.Copy(io.Discard, res.Body)
		next.ServeHTTP(w, r)
		return
	}
	relay(w, res)
}

func (c *Client) unreachable(w http.ResponseWriter, r *http.Request, next http.Handler, err error) {
	if errors.Is(err, context.Canceled) && r.Context().Err() != nil {
		return
	}
	if timedOut(err) {
		c.logger.Printf("capgate: gate timed out, answering 503: %v", err)
		http.Error(w, "service unavailable", http.StatusServiceUnavailable)
		return
	}
	if c.failClosed || next == nil || !connectFailed(err) {
		c.logger.Printf("capgate: gate unreachable, answering 503: %v", err)
		http.Error(w, "service unavailable", http.StatusServiceUnavailable)
		return
	}
	c.logger.Printf("capgate: gate unreachable, failing open: %v", err)
	next.ServeHTTP(w, r)
}

func relay(w http.ResponseWriter, res *http.Response) {
	h := w.Header()
	for k, v := range res.Header {
		if k == "Connection" || k == "Keep-Alive" || k == "Transfer-Encoding" || k == "X-Cap-Gate-Status" {
			continue
		}
		h[k] = append([]string(nil), v...)
	}
	status := res.StatusCode
	if n, err := strconv.Atoi(res.Header.Get("X-Cap-Gate-Status")); err == nil && n >= 100 && n <= 599 {
		status = n
	}
	w.WriteHeader(status)
	io.Copy(w, res.Body)
}
