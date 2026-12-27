require "minitest/autorun"
require "json"
require "socket"
require "rack"
require "cap/gate"

class GateTest < Minitest::Test
  BROWSER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36".freeze
  GATE = ENV.fetch("CAP_TEST_GATE", "http://127.0.0.1:18941")
  DOWN = ENV.fetch("CAP_TEST_DOWN", "http://127.0.0.1:18942")
  APP = ->(_env) { [200, { "content-type" => "text/plain" }, ["app ok"]] }

  def stack(gate, fail_open: true)
    Rack::MockRequest.new(
      Cap::Gate::Middleware.new(APP, gate_url: gate, fail_open: fail_open, skip: ["/healthz"], logger: Logger.new(nil))
    )
  end

  def env(agent, extra = {})
    { "HTTP_USER_AGENT" => agent, "REMOTE_ADDR" => "203.0.113.7", "HTTP_HOST" => "app.test" }.merge(extra)
  end

  def test_curl_reaches_app
    res = stack(GATE).get("/", env("curl/8"))
    assert_equal 200, res.status
    assert_equal "app ok", res.body
  end

  def test_browser_gets_challenge
    res = stack(GATE).get("/page?x=1", env(BROWSER, "HTTP_ACCEPT" => "text/html"))
    assert_equal 200, res.status
    assert_equal "CHALLENGE", res.headers["x-cap-gate-action"]
    assert_nil res.headers["x-cap-gate-status"]
    assert_includes res.body, "<cap-widget"
  end

  def test_gptbot_denied
    assert_equal 403, stack(GATE).get("/", env("Mozilla/5.0 HeadlessChrome/131.0")).status
  end

  def test_widget_script_proxied
    res = stack(GATE).get("/.cap/cap.min.js", env("curl/8"))
    assert_equal 200, res.status
    refute_equal "app ok", res.body
    refute_empty res.body
  end

  def test_challenge_post_proxied
    res = stack(GATE).post("/.cap/api/challenge", env(BROWSER, "CONTENT_TYPE" => "application/json", input: "{}"))
    assert_equal 200, res.status
    assert_match(/json/, res.headers["content-type"])
    assert JSON.parse(res.body).key?("token")
  end

  def test_oversized_bodies_are_refused
    res = stack(GATE).post("/.cap/api/redeem", env(BROWSER, input: "a" * 70_000))
    assert_equal 413, res.status
  end

  def test_gate_down_fails_open
    res = stack(DOWN).get("/", env("Mozilla/5.0 HeadlessChrome/131.0"))
    assert_equal 200, res.status
    assert_equal "app ok", res.body
  end

  def test_gate_down_fails_closed
    assert_equal 503, stack(DOWN, fail_open: false).get("/", env("curl/8")).status
  end

  def test_skip_bypasses_gate
    assert_equal 200, stack(DOWN, fail_open: false).get("/healthz", env("curl/8")).status
  end

  def test_skip_ignores_ambiguous_paths
    ["/healthz/../admin", "/healthz;/admin", "/healthz//admin"].each do |path|
      assert_equal 503, stack(DOWN, fail_open: false).get(path, env("curl/8")).status, path
    end
  end

  def test_connection_reused
    middleware = Cap::Gate::Middleware.new(APP, gate_url: GATE, logger: Logger.new(nil), pool_size: 1)
    request = Rack::MockRequest.new(middleware)
    3.times { assert_equal 200, request.get("/", env("curl/8")).status }
    assert_equal 1, middleware.instance_variable_get(:@created)
  end

  def recorder
    server = TCPServer.new("127.0.0.1", 0)
    seen = Queue.new
    Thread.new do
      loop do
        client = server.accept
        headers = []
        while (line = client.gets) && line != "\r\n"
          headers << line.chomp.split(": ", 2)
        end
        seen << headers.drop(1)
        client.write("HTTP/1.1 200 OK\r\nX-Cap-Gate-Action: ALLOW\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
        client.close
      end
    end
    ["http://127.0.0.1:#{server.addr[1]}", seen]
  end

  def values(headers, name)
    headers.select { |k, _| k.casecmp?(name) }.map(&:last)
  end

  def test_a_trusted_proxy_sets_the_scheme
    url, seen = recorder
    request = Rack::MockRequest.new(Cap::Gate::Middleware.new(APP, gate_url: url, logger: Logger.new(nil),
                                                                  trusted_proxies: ["203.0.113.0/24"]))
    request.get("/", env("curl/8", "HTTP_X_FORWARDED_PROTO" => "https"))
    assert_equal ["https"], values(seen.pop, "x-forwarded-proto")
  end

  def test_forwarded_headers_replace_visitor_copies
    url, seen = recorder
    request = Rack::MockRequest.new(Cap::Gate::Middleware.new(APP, gate_url: url, logger: Logger.new(nil)))
    res = request.get("/real?a=1", env("curl/8",
                                       "HTTP_X_FORWARDED_URI" => "/.well-known/x",
                                       "HTTP_X_FORWARDED_METHOD" => "OPTIONS",
                                       "HTTP_X_FORWARDED_HOST" => "evil.test",
                                       "HTTP_X_FORWARDED_PROTO" => "https",
                                       "HTTP_X_FORWARDED_FOR" => "198.51.100.1",
                                       "HTTP_X_REAL_IP" => "198.51.100.1",
                                       "HTTP_X_ORIGINAL_URI" => "/.well-known/x",
                                       "HTTP_X_CAP_INLINE" => "0",
                                       "HTTP_X_CAP_OTHER" => "1"))
    assert_equal 200, res.status
    headers = seen.pop
    assert_equal ["/real?a=1"], values(headers, "x-forwarded-uri")
    assert_equal ["GET"], values(headers, "x-forwarded-method")
    assert_equal ["app.test"], values(headers, "x-forwarded-host")
    assert_equal ["http"], values(headers, "x-forwarded-proto")
    assert_equal ["203.0.113.7"], values(headers, "x-real-ip")
    assert_equal ["1"], values(headers, "x-cap-inline")
    %w[x-forwarded-for x-original-uri x-cap-other].each { |name| assert_empty values(headers, name) }
  end

  def test_trusted_proxies_use_rightmost_untrusted_hop
    url, seen = recorder
    middleware = Cap::Gate::Middleware.new(APP, gate_url: url, logger: Logger.new(nil),
                                                trusted_proxies: ["10.0.0.0/8"])
    request = Rack::MockRequest.new(middleware)
    request.get("/", env("curl/8", "REMOTE_ADDR" => "10.0.0.1", "HTTP_X_FORWARDED_FOR" => "1.1.1.1, 203.0.113.9, 10.0.0.2"))
    assert_equal ["203.0.113.9"], values(seen.pop, "x-real-ip")
    request.get("/", env("curl/8", "HTTP_X_FORWARDED_FOR" => "198.51.100.1"))
    assert_equal ["203.0.113.7"], values(seen.pop, "x-real-ip")
  end

  def test_bad_host_rejected
    ["a@b", "evil.test/x", "evil.test?x"].each do |host|
      assert_equal 400, stack(DOWN).get("/", env("curl/8", "HTTP_HOST" => host)).status
    end
  end

  def test_timeout_fails_closed
    server = TCPServer.new("127.0.0.1", 0)
    middleware = Cap::Gate::Middleware.new(APP, gate_url: "http://127.0.0.1:#{server.addr[1]}", timeout: 0.3,
                                                logger: Logger.new(nil))
    assert_equal 503, Rack::MockRequest.new(middleware).get("/", env("curl/8")).status
  ensure
    server&.close
  end
end
