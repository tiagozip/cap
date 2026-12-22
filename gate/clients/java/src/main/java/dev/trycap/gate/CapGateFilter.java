package dev.trycap.gate;

import jakarta.servlet.Filter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.FilterConfig;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.SocketException;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.channels.UnresolvedAddressException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.logging.Level;
import java.util.logging.Logger;

public class CapGateFilter implements Filter {
    private static final Logger LOG = Logger.getLogger(CapGateFilter.class.getName());
    private static final Set<String> HOP_BY_HOP = Set.of("connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer");
    private static final Set<String> RESTRICTED = Set.of("host", "content-length", "expect", "http2-settings");
    private static final Pattern VALID_HOST = Pattern.compile("(?:[A-Za-z0-9.-]+|\\[[0-9A-Fa-f:.]+\\])(?::[0-9]+)?");
    private static final int MAX_BODY = 65536;
    private static final Pattern AMBIGUOUS = Pattern.compile("%(?:2f|5c|2e|3b)|\\\\|;|//|/\\.{1,2}(?:/|$)", Pattern.CASE_INSENSITIVE);
    private static final Pattern IPV4 = Pattern.compile("(?:25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])(?:\\.(?:25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])){3}");
    private static final Pattern IPV6 = Pattern.compile("[0-9A-Fa-f:.]*:[0-9A-Fa-f:.]*");
    private static final Set<String> RESPONSE_SKIP = Set.of("connection", "keep-alive", "transfer-encoding", ":status", "x-cap-gate-status");

    private CapGateOptions options;
    private HttpClient client;
    private String gateUrl;
    private String prefix;
    private List<byte[][]> trustedProxies;

    public CapGateFilter() {
    }

    public CapGateFilter(CapGateOptions options) {
        configure(options);
    }

    @Override
    public void init(FilterConfig config) {
        if (client != null) return;
        CapGateOptions o = new CapGateOptions();
        if (config != null) {
            o.setGateUrl(config.getInitParameter("gateUrl"));
            o.setPrefix(config.getInitParameter("prefix"));
            String timeout = config.getInitParameter("timeoutMillis");
            if (timeout != null && !timeout.isBlank()) o.setTimeout(Duration.ofMillis(Long.parseLong(timeout.trim())));
            String failOpen = config.getInitParameter("failOpen");
            if (failOpen != null && !failOpen.isBlank()) o.setFailOpen(Boolean.parseBoolean(failOpen.trim()));
            String skip = config.getInitParameter("skip");
            if (skip != null && !skip.isBlank()) o.setSkip(Arrays.stream(skip.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList());
            String trusted = config.getInitParameter("trustedProxies");
            if (trusted != null && !trusted.isBlank()) o.setTrustedProxies(Arrays.stream(trusted.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList());
        }
        configure(o);
    }

    private void configure(CapGateOptions o) {
        options = o;
        gateUrl = o.getGateUrl();
        prefix = o.getPrefix();
        trustedProxies = new ArrayList<>();
        for (String cidr : o.getTrustedProxies()) {
            String[] parts = cidr.trim().split("/", 2);
            byte[] net = parseIp(parts[0]);
            int max = net == null ? 0 : net.length * 8;
            int bits = parts.length == 2 && parts[1].matches("[0-9]{1,3}") ? Integer.parseInt(parts[1]) : parts.length == 2 ? -1 : max;
            if (net == null || bits < 0 || bits > max) throw new IllegalArgumentException("invalid trusted proxy: " + cidr);
            trustedProxies.add(new byte[][] {net, {(byte) bits}});
        }
        client = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .followRedirects(HttpClient.Redirect.NEVER)
                .connectTimeout(o.getTimeout())
                .proxy(HttpClient.Builder.NO_PROXY)
                .build();
    }

    @Override
    public void doFilter(ServletRequest req, ServletResponse res, FilterChain chain) throws IOException, ServletException {
        if (!(req instanceof HttpServletRequest request) || !(res instanceof HttpServletResponse response)) {
            chain.doFilter(req, res);
            return;
        }
        if (client == null) init(null);
        String path = request.getRequestURI();
        if (options.getSkip().stream().anyMatch(path::startsWith) && !AMBIGUOUS.matcher(path).find()) {
            chain.doFilter(request, response);
            return;
        }
        String host = host(request);
        if (!host.isEmpty() && !VALID_HOST.matcher(host).matches()) {
            response.sendError(HttpServletResponse.SC_BAD_REQUEST, "bad request");
            return;
        }
        if (path.startsWith(prefix)) {
            proxy(request, response);
            return;
        }
        check(request, response, chain);
    }

    private static String uri(HttpServletRequest request) {
        String query = request.getQueryString();
        return query == null ? request.getRequestURI() : request.getRequestURI() + "?" + query;
    }

    private static String host(HttpServletRequest request) {
        String host = request.getHeader("Host");
        if (host != null) return host;
        int port = request.getServerPort();
        boolean standard = ("http".equals(request.getScheme()) && port == 80) || ("https".equals(request.getScheme()) && port == 443);
        return standard ? request.getServerName() : request.getServerName() + ":" + port;
    }

    private static boolean skippable(String name, boolean check) {
        String n = name.toLowerCase(Locale.ROOT);
        return HOP_BY_HOP.contains(n) || RESTRICTED.contains(n) || n.startsWith("proxy-")
                || n.equals("forwarded") || n.equals("x-real-ip") || n.startsWith("x-forwarded-") || n.startsWith("x-original-")
                || (n.startsWith("x-cap-") && (check || !n.equals("x-cap-ray")))
                || (check && n.equals("content-type"));
    }

    private static byte[] parseIp(String value) {
        String v = value.trim();
        if (!IPV4.matcher(v).matches() && !IPV6.matcher(v).matches()) return null;
        try {
            return InetAddress.getByName(v).getAddress();
        } catch (UnknownHostException e) {
            return null;
        }
    }

    private boolean trusted(byte[] ip) {
        for (byte[][] proxy : trustedProxies) {
            byte[] net = proxy[0];
            int bits = proxy[1][0] & 0xff;
            if (net.length != ip.length) continue;
            int full = bits / 8;
            int rest = bits % 8;
            if (!Arrays.equals(ip, 0, full, net, 0, full)) continue;
            if (rest == 0 || ((ip[full] ^ net[full]) & 0xff) >> (8 - rest) == 0) return true;
        }
        return false;
    }

    private String clientIp(HttpServletRequest request) {
        String peer = request.getRemoteAddr();
        byte[] ip = peer == null ? null : parseIp(peer);
        if (ip == null || !trusted(ip)) return peer;
        List<String> hops = new ArrayList<>();
        for (String value : Collections.list(request.getHeaders("X-Forwarded-For"))) hops.addAll(Arrays.asList(value.split(",")));
        for (int i = hops.size() - 1; i >= 0; i--) {
            byte[] hop = parseIp(hops.get(i));
            if (hop == null) break;
            ip = hop;
            if (!trusted(ip)) break;
        }
        try {
            return InetAddress.getByAddress(ip).getHostAddress();
        } catch (UnknownHostException e) {
            return peer;
        }
    }

    private static boolean connectFailed(Exception e) {
        if (e instanceof HttpTimeoutException) return false;
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof SocketException || t instanceof UnresolvedAddressException || t instanceof UnknownHostException) return true;
        }
        return false;
    }

    private void copyHeaders(HttpServletRequest request, HttpRequest.Builder builder, boolean check) {
        for (String name : Collections.list(request.getHeaderNames())) {
            if (skippable(name, check)) continue;
            for (String value : Collections.list(request.getHeaders(name))) builder.header(name, value);
        }
        builder.header("X-Forwarded-Proto", request.isSecure() ? "https" : "http");
        builder.header("X-Forwarded-Host", host(request));
        builder.header("X-Real-IP", clientIp(request));
    }

    private void proxy(HttpServletRequest request, HttpServletResponse response) throws IOException {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(gateUrl + uri(request))).timeout(options.getTimeout());
        copyHeaders(request, builder, false);
        boolean hasBody = request.getContentLengthLong() > 0 || request.getHeader("Transfer-Encoding") != null;
        byte[] sent = hasBody ? request.getInputStream().readNBytes(MAX_BODY + 1) : new byte[0];
        if (sent.length > MAX_BODY) {
            response.sendError(HttpServletResponse.SC_REQUEST_ENTITY_TOO_LARGE);
            return;
        }
        HttpRequest.BodyPublisher body = hasBody
                ? HttpRequest.BodyPublishers.ofByteArray(sent)
                : HttpRequest.BodyPublishers.noBody();
        builder.method(request.getMethod(), body);
        HttpResponse<InputStream> gate;
        try {
            gate = client.send(builder.build(), HttpResponse.BodyHandlers.ofInputStream());
        } catch (IOException e) {
            LOG.log(Level.WARNING, "cap gate unreachable: " + e);
            response.sendError(HttpServletResponse.SC_BAD_GATEWAY, "cap gate unavailable");
            return;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            response.sendError(HttpServletResponse.SC_BAD_GATEWAY, "cap gate unavailable");
            return;
        }
        relay(gate, response);
    }

    private void check(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws IOException, ServletException {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(gateUrl + prefix + "check")).timeout(options.getTimeout()).GET();
        copyHeaders(request, builder, true);
        builder.header("X-Cap-Inline", "1");
        builder.header("X-Forwarded-Method", request.getMethod());
        builder.header("X-Forwarded-Uri", uri(request));
        HttpResponse<InputStream> gate;
        try {
            gate = client.send(builder.build(), HttpResponse.BodyHandlers.ofInputStream());
        } catch (IOException e) {
            unreachable(request, response, chain, e);
            return;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            unreachable(request, response, chain, e);
            return;
        }
        if ("ALLOW".equalsIgnoreCase(gate.headers().firstValue("X-Cap-Gate-Action").orElse(""))) {
            try (InputStream in = gate.body()) {
                in.transferTo(java.io.OutputStream.nullOutputStream());
            }
            chain.doFilter(request, response);
            return;
        }
        relay(gate, response);
    }

    private void unreachable(HttpServletRequest request, HttpServletResponse response, FilterChain chain, Exception e) throws IOException, ServletException {
        if (e instanceof HttpTimeoutException) {
            LOG.log(Level.WARNING, "cap gate timed out, answering 503: " + e);
            response.sendError(HttpServletResponse.SC_SERVICE_UNAVAILABLE, "service unavailable");
            return;
        }
        if (!options.isFailOpen() || !connectFailed(e)) {
            LOG.log(Level.WARNING, "cap gate unreachable, answering 503: " + e);
            response.sendError(HttpServletResponse.SC_SERVICE_UNAVAILABLE, "service unavailable");
            return;
        }
        LOG.log(Level.WARNING, "cap gate unreachable, failing open: " + e);
        chain.doFilter(request, response);
    }

    private static void relay(HttpResponse<InputStream> gate, HttpServletResponse response) throws IOException {
        int status = gate.statusCode();
        String override = gate.headers().firstValue("X-Cap-Gate-Status").orElse("");
        if (override.matches("[0-9]{3}")) {
            int n = Integer.parseInt(override);
            if (n >= 100 && n <= 599) status = n;
        }
        response.setStatus(status);
        gate.headers().map().forEach((name, values) -> {
            if (RESPONSE_SKIP.contains(name.toLowerCase(Locale.ROOT))) return;
            for (int i = 0; i < values.size(); i++) {
                if (i == 0) response.setHeader(name, values.get(i));
                else response.addHeader(name, values.get(i));
            }
        });
        try (InputStream in = gate.body()) {
            in.transferTo(response.getOutputStream());
        }
        response.flushBuffer();
    }
}
