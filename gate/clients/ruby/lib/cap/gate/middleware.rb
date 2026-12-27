require "ipaddr"
require "net/http"
require "uri"
require "logger"
require "rack"

module Cap
  module Gate
    class Middleware
      HOP_BY_HOP = %w[connection keep-alive transfer-encoding upgrade te trailer].freeze
      RESPONSE_SKIP = %w[connection keep-alive transfer-encoding x-cap-gate-status].freeze
      VALID_HOST = /\A(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]+)?\z/.freeze
      UNREACHABLE = [Errno::ECONNREFUSED, Errno::ECONNRESET, SocketError, EOFError].freeze
      MAX_BODY = 65_536
      AMBIGUOUS = %r{%(?:2f|5c|2e|3b)|\\|;|//|/\.{1,2}(?:/|\z)}i.freeze
      TIMEOUTS = [Net::OpenTimeout, Net::ReadTimeout, Net::WriteTimeout, Timeout::Error].freeze

      def initialize(app, gate_url: nil, prefix: nil, timeout: 3, fail_open: true, skip: [], logger: nil, pool_size: 8,
                     trusted_proxies: [])
        @app = app
        @gate = URI(present(gate_url) || present(ENV["CAP_GATE_URL"]) || "http://127.0.0.1:8923")
        @base_path = @gate.path.to_s.chomp("/")
        prefix = present(prefix) || present(ENV["CAP_GATE_PREFIX"]) || "/.cap/"
        prefix = "/#{prefix}" unless prefix.start_with?("/")
        prefix = "#{prefix}/" unless prefix.end_with?("/")
        @prefix = prefix
        @timeout = timeout
        @fail_open = fail_open
        @skip = Array(skip)
        @trusted_proxies = Array(trusted_proxies).map { |c| IPAddr.new(c.to_s.strip) }
        @logger = logger || Logger.new($stderr)
        @pool = Queue.new
        @pool_size = pool_size
        @created = 0
        @lock = Mutex.new
      end

      def call(env)
        path = env["PATH_INFO"].to_s
        path = "/" if path.empty?
        full = "#{env['SCRIPT_NAME']}#{path}"
        return @app.call(env) if @skip.any? { |s| full.start_with?(s) } && !AMBIGUOUS.match?(full)
        return [400, { "content-type" => "text/plain" }, ["bad request"]] unless valid_host?(host_of(env))
        return proxy(env, full) if full.start_with?(@prefix)

        check(env, full)
      end

      private

      def present(value)
        value.nil? || value.to_s.empty? ? nil : value.to_s
      end

      def valid_host?(host)
        host.empty? || VALID_HOST.match?(host)
      end

      def host_of(env)
        (env["HTTP_HOST"] || Rack::Request.new(env).host_with_port).to_s
      end

      def spoofable?(name, keep_ray)
        return true if name == "forwarded" || name == "x-real-ip"
        return true if name.start_with?("x-forwarded-", "x-original-")

        name.start_with?("x-cap-") && !(keep_ray && name == "x-cap-ray")
      end

      def parse_ip(value)
        ip = IPAddr.new(value.to_s.strip)
        ip.ipv4_mapped? ? ip.native : ip
      rescue IPAddr::Error
        nil
      end

      def trusted?(ip)
        @trusted_proxies.any? { |net| net.family == ip.family && net.include?(ip) }
      end

      def client_ip(env)
        peer = env["REMOTE_ADDR"].to_s
        ip = parse_ip(peer)
        return peer if ip.nil? || !trusted?(ip)

        env["HTTP_X_FORWARDED_FOR"].to_s.split(",").reverse_each do |hop|
          hop = parse_ip(hop)
          break if hop.nil?

          ip = hop
          break unless trusted?(ip)
        end
        ip.to_s
      end

      def request_headers(env, keep_ray)
        headers = {}
        env.each do |key, value|
          name = if key.start_with?("HTTP_")
                   key[5..].downcase.tr("_", "-")
                 elsif key == "CONTENT_TYPE" || key == "CONTENT_LENGTH"
                   key.downcase.tr("_", "-")
                 end
          next if name.nil? || value.to_s.empty?
          next if HOP_BY_HOP.include?(name) || name.start_with?("proxy-") || spoofable?(name, keep_ray)

          headers[name] = value.to_s
        end
        headers
      end

      def uri_of(env, full)
        query = env["QUERY_STRING"].to_s
        query.empty? ? full : "#{full}?#{query}"
      end

      def https?(env)
        peer = parse_ip(env["REMOTE_ADDR"])
        return Rack::Request.new(env).scheme == "https" if peer && trusted?(peer)

        env["HTTPS"] == "on" || env["rack.url_scheme"] == "https"
      end

      def forwarded(env, headers)
        headers["x-forwarded-proto"] = https?(env) ? "https" : "http"
        headers["x-forwarded-host"] = host_of(env)
        headers["x-real-ip"] = client_ip(env)
        headers
      end

      def proxy(env, full)
        headers = forwarded(env, request_headers(env, true))
        input = env["rack.input"]
        body = input&.read(MAX_BODY + 1)
        return [413, { "content-type" => "text/plain" }, ["too large"]] if body && body.bytesize > MAX_BODY

        input.rewind if input.respond_to?(:rewind)
        body = nil if body&.empty?
        method = env["REQUEST_METHOD"]
        request = Net::HTTPGenericRequest.new(method, !body.nil?, method != "HEAD", "#{@base_path}#{uri_of(env, full)}")
        headers.each { |k, v| request[k] = v }
        request.body = body if body
        relay(perform(request))
      rescue StandardError => e
        @logger.warn("cap gate unreachable: #{e.class}: #{e.message}")
        [502, { "content-type" => "text/plain" }, ["cap gate unavailable"]]
      end

      def check(env, full)
        headers = forwarded(env, request_headers(env, false))
        headers.delete("content-length")
        headers.delete("content-type")
        headers["x-cap-inline"] = "1"
        headers["x-forwarded-method"] = env["REQUEST_METHOD"]
        headers["x-forwarded-uri"] = uri_of(env, full)
        request = Net::HTTP::Get.new("#{@base_path}#{@prefix}check")
        request.delete("accept-encoding")
        headers.each { |k, v| request[k] = v }
        response = begin
          perform(request)
        rescue StandardError => e
          if TIMEOUTS.any? { |t| e.is_a?(t) }
            @logger.warn("cap gate timed out, answering 503: #{e.class}: #{e.message}")
            return [503, { "content-type" => "text/plain" }, ["service unavailable"]]
          end
          unless @fail_open && UNREACHABLE.any? { |t| e.is_a?(t) }
            @logger.warn("cap gate unreachable, answering 503: #{e.class}: #{e.message}")
            return [503, { "content-type" => "text/plain" }, ["service unavailable"]]
          end
          @logger.warn("cap gate unreachable, failing open: #{e.class}: #{e.message}")
          return @app.call(env)
        end
        return @app.call(env) if response["x-cap-gate-action"].to_s.casecmp?("ALLOW")

        relay(response)
      end

      def perform(request)
        http = checkout
        begin
          response = http.request(request)
        rescue StandardError
          http.finish if http.started?
          http = nil
          @lock.synchronize { @created -= 1 }
          raise
        end
        @pool << http
        response
      end

      def checkout
        return @pool.pop(true) unless @pool.empty?

        create = @lock.synchronize do
          next false if @created >= @pool_size

          @created += 1
          true
        end
        return @pool.pop unless create

        connection
      rescue ThreadError
        retry
      end

      def connection
        http = Net::HTTP.new(@gate.host, @gate.port, nil)
        http.use_ssl = @gate.scheme == "https"
        http.open_timeout = @timeout
        http.read_timeout = @timeout
        http.write_timeout = @timeout
        http.keep_alive_timeout = 30
        http.start
        http
      rescue StandardError
        @lock.synchronize { @created -= 1 }
        raise
      end

      def relay(response)
        headers = {}
        rack3 = Rack.release.to_s.split(".").first.to_i >= 3
        response.each_capitalized_name do |name|
          key = name.downcase
          next if RESPONSE_SKIP.include?(key)

          values = response.get_fields(name)
          headers[key] = rack3 ? (values.length == 1 ? values.first : values) : values.join("\n")
        end
        status = response.code.to_i
        override = response["x-cap-gate-status"].to_s.strip
        status = override.to_i if override.match?(/\A\d{3}\z/) && override.to_i.between?(100, 599)
        [status, headers, [response.body.to_s]]
      end
    end
  end
end
