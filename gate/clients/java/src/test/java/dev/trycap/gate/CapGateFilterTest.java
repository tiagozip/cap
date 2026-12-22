package dev.trycap.gate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import org.eclipse.jetty.ee10.servlet.FilterHolder;
import org.eclipse.jetty.ee10.servlet.ServletContextHandler;
import org.eclipse.jetty.ee10.servlet.ServletHolder;
import org.eclipse.jetty.server.Server;
import org.eclipse.jetty.server.ServerConnector;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

class CapGateFilterTest {
    static final String GATE = env("CAP_TEST_GATE", "http://127.0.0.1:18945");
    static final String DOWN = env("CAP_TEST_DOWN", "http://127.0.0.1:18946");
    static final String BROWSER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    static final List<Server> SERVERS = new ArrayList<>();
    static final HttpClient HTTP = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).followRedirects(HttpClient.Redirect.NEVER).build();
    static String open;
    static String closed;

    static String env(String name, String fallback) {
        String value = System.getenv(name);
        return value == null || value.isBlank() ? fallback : value;
    }

    static String app(String gate, boolean failOpen) throws Exception {
        return app(new CapGateOptions().setGateUrl(gate).setFailOpen(failOpen).setSkip(List.of("/healthz")));
    }

    static String app(CapGateOptions options) throws Exception {
        Server server = new Server();
        ServerConnector connector = new ServerConnector(server);
        connector.setHost("127.0.0.1");
        connector.setPort(0);
        server.addConnector(connector);
        ServletContextHandler context = new ServletContextHandler();
        context.addServlet(new ServletHolder(new HttpServlet() {
            @Override
            protected void service(HttpServletRequest req, HttpServletResponse res) throws IOException {
                res.setContentType("text/plain");
                res.getWriter().write("app ok");
            }
        }), "/*");
        context.addFilter(new FilterHolder(new CapGateFilter(options)), "/*", EnumSet.of(DispatcherType.REQUEST));
        server.setHandler(context);
        server.start();
        SERVERS.add(server);
        return "http://127.0.0.1:" + connector.getLocalPort();
    }

    @BeforeAll
    static void start() throws Exception {
        open = app(GATE, true);
        closed = app(DOWN, false);
    }

    @AfterAll
    static void stop() throws Exception {
        for (Server server : SERVERS) server.stop();
    }

    static HttpResponse<String> get(String url, String agent, String accept) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url)).header("User-Agent", agent);
        if (accept != null) builder.header("Accept", accept);
        return HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void curlReachesApp() throws Exception {
        HttpResponse<String> res = get(open + "/", "curl/8", null);
        assertEquals(200, res.statusCode());
        assertEquals("app ok", res.body());
    }

    @Test
    void browserGetsChallenge() throws Exception {
        HttpResponse<String> res = get(open + "/page?x=1", BROWSER, "text/html");
        assertEquals(200, res.statusCode());
        assertEquals("CHALLENGE", res.headers().firstValue("X-Cap-Gate-Action").orElse(""));
        assertTrue(res.headers().firstValue("X-Cap-Gate-Status").isEmpty());
        assertTrue(res.body().contains("<cap-widget"));
    }

    @Test
    void gptBotDenied() throws Exception {
        assertEquals(403, get(open + "/", "Mozilla/5.0 HeadlessChrome/131.0", null).statusCode());
    }

    @Test
    void widgetScriptProxied() throws Exception {
        HttpResponse<String> res = get(open + "/.cap/cap.min.js", "curl/8", null);
        assertEquals(200, res.statusCode());
        assertFalse(res.body().isEmpty());
        assertNotEquals("app ok", res.body());
    }

    @Test
    void challengePostProxied() throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create(open + "/.cap/api/challenge"))
                .header("User-Agent", BROWSER)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{}"))
                .build();
        HttpResponse<String> res = HTTP.send(request, HttpResponse.BodyHandlers.ofString());
        assertEquals(200, res.statusCode());
        assertTrue(res.headers().firstValue("Content-Type").orElse("").contains("json"));
        assertTrue(res.body().contains("\"token\""));
    }

    @Test
    void oversizedBodiesAreRefused() throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create(open + "/.cap/api/redeem"))
                .header("User-Agent", BROWSER)
                .POST(HttpRequest.BodyPublishers.ofString("a".repeat(70000)))
                .build();
        assertEquals(413, HTTP.send(request, HttpResponse.BodyHandlers.ofString()).statusCode());
    }

    @Test
    void gateDownFailsOpen() throws Exception {
        String url = app(DOWN, true);
        HttpResponse<String> res = get(url + "/", "Mozilla/5.0 HeadlessChrome/131.0", null);
        assertEquals(200, res.statusCode());
        assertEquals("app ok", res.body());
    }

    @Test
    void gateDownFailsClosed() throws Exception {
        assertEquals(503, get(closed + "/", "curl/8", null).statusCode());
    }

    @Test
    void skipBypassesGate() throws Exception {
        assertEquals(200, get(closed + "/healthz", "curl/8", null).statusCode());
    }

    @Test
    void skipIgnoresAmbiguousPaths() throws Exception {
        for (String path : List.of("/healthz;/admin", "/healthz//admin", "/healthz/%2e%2e/admin"))
            assertNotEquals(200, get(closed + path, "curl/8", null).statusCode(), path);
    }

    static String recorder(BlockingQueue<Headers> seen) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            seen.add(exchange.getRequestHeaders());
            exchange.getResponseHeaders().set("X-Cap-Gate-Action", "ALLOW");
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
        });
        server.start();
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @Test
    void forwardedHeadersReplaceVisitorCopies() throws Exception {
        BlockingQueue<Headers> seen = new LinkedBlockingQueue<>();
        String url = app(recorder(seen), true);
        HttpRequest request = HttpRequest.newBuilder(URI.create(url + "/real?a=1"))
                .header("User-Agent", "curl/8")
                .header("X-Forwarded-Uri", "/.well-known/x")
                .header("X-Forwarded-Method", "OPTIONS")
                .header("X-Forwarded-Host", "evil.test")
                .header("X-Forwarded-Proto", "https")
                .header("X-Forwarded-For", "198.51.100.1")
                .header("X-Real-IP", "198.51.100.1")
                .header("X-Original-Uri", "/.well-known/x")
                .header("X-Cap-Inline", "0")
                .header("X-Cap-Other", "1")
                .build();
        assertEquals(200, HTTP.send(request, HttpResponse.BodyHandlers.ofString()).statusCode());
        Headers h = seen.take();
        assertEquals(List.of("/real?a=1"), h.get("X-Forwarded-Uri"));
        assertEquals(List.of("GET"), h.get("X-Forwarded-Method"));
        assertEquals(List.of(url.substring("http://".length())), h.get("X-Forwarded-Host"));
        assertEquals(List.of("http"), h.get("X-Forwarded-Proto"));
        assertEquals(List.of("127.0.0.1"), h.get("X-Real-IP"));
        assertEquals(List.of("1"), h.get("X-Cap-Inline"));
        for (String name : List.of("X-Forwarded-For", "X-Original-Uri", "X-Cap-Other")) assertFalse(h.containsKey(name), name);
    }

    @Test
    void trustedProxiesUseRightmostUntrustedHop() throws Exception {
        BlockingQueue<Headers> seen = new LinkedBlockingQueue<>();
        String url = app(new CapGateOptions().setGateUrl(recorder(seen)).setTrustedProxies(List.of("127.0.0.0/8", "10.0.0.0/8")));
        HttpRequest request = HttpRequest.newBuilder(URI.create(url + "/"))
                .header("X-Forwarded-For", "1.1.1.1, 203.0.113.9, 10.0.0.2")
                .build();
        HTTP.send(request, HttpResponse.BodyHandlers.ofString());
        assertEquals(List.of("203.0.113.9"), seen.take().get("X-Real-IP"));
    }

    @Test
    void badHostRejected() throws Exception {
        for (String host : List.of("a@b", "evil.test/x", "evil.test?x")) {
            try (Socket socket = new Socket("127.0.0.1", URI.create(closed).getPort())) {
                socket.getOutputStream().write(("GET / HTTP/1.1\r\nHost: " + host + "\r\nConnection: close\r\n\r\n").getBytes());
                String line = new String(socket.getInputStream().readNBytes(12));
                assertEquals("HTTP/1.1 400", line, host);
            }
        }
    }

    @Test
    void timeoutFailsClosed() throws Exception {
        try (ServerSocket silent = new ServerSocket(0, 50, java.net.InetAddress.getLoopbackAddress())) {
            String url = app(new CapGateOptions().setGateUrl("http://127.0.0.1:" + silent.getLocalPort()).setTimeout(java.time.Duration.ofMillis(300)));
            assertEquals(503, get(url + "/", "curl/8", null).statusCode());
        }
    }
}
