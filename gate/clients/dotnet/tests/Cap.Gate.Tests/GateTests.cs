using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using Cap.Gate;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Xunit;

namespace Cap.Gate.Tests;

public sealed class GateFixture : IAsyncLifetime
{
    public const int GatePort = 18951;
    public const int DownPort = 18952;
    public const int OpenPort = 18953;
    public const int ClosedPort = 18954;
    private const string Browser = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    private Process? _gate;
    private readonly List<WebApplication> _apps = new();
    public HttpClient Http { get; } = new(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });

    public static string BrowserAgent => Browser;

    public async ValueTask InitializeAsync()
    {
        var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../../.."));
        var start = new ProcessStartInfo("bun", Path.Combine(root, "src/cli.js")) { RedirectStandardOutput = true, RedirectStandardError = true };
        start.Environment["CAP_GATE_SECRET"] = "test-secret-0123456789abcdef0123456789";
        start.Environment["CAP_POLICY"] = Path.Combine(root, "clients/test-policy.yaml");
        start.Environment["BIND"] = $"127.0.0.1:{GatePort}";
        start.Environment["TARGET"] = "http://127.0.0.1:9";
        _gate = Process.Start(start)!;
        _gate.BeginOutputReadLine();
        _gate.BeginErrorReadLine();
        for (var i = 0; i < 100; i++)
        {
            try
            {
                using var socket = new TcpClient();
                await socket.ConnectAsync("127.0.0.1", GatePort);
                break;
            }
            catch (SocketException)
            {
                await Task.Delay(100);
            }
        }
        _apps.Add(await App(GatePort, OpenPort, true));
        _apps.Add(await App(DownPort, ClosedPort + 1, true));
        _apps.Add(await App(DownPort, ClosedPort, false));
    }

    private static async Task<WebApplication> App(int gatePort, int port, bool failOpen)
    {
        var builder = WebApplication.CreateBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls($"http://127.0.0.1:{port}");
        builder.Services.AddCapGate(o =>
        {
            o.GateUrl = $"http://127.0.0.1:{gatePort}";
            o.FailOpen = failOpen;
            o.Skip.Add("/healthz");
        });
        var app = builder.Build();
        app.UseCapGate();
        app.MapGet("/", () => "app ok");
        app.MapGet("/healthz", () => "healthy");
        await app.StartAsync();
        return app;
    }

    public async ValueTask DisposeAsync()
    {
        foreach (var app in _apps) await app.DisposeAsync();
        if (_gate is { HasExited: false })
        {
            _gate.Kill(true);
            await _gate.WaitForExitAsync();
        }
        _gate?.Dispose();
    }
}

public sealed class GateTests(GateFixture fixture) : IClassFixture<GateFixture>
{
    private readonly HttpClient _http = fixture.Http;
    private static string Url(int port, string path) => $"http://127.0.0.1:{port}{path}";

    private static HttpRequestMessage Get(string url, string agent, string? accept = null)
    {
        var message = new HttpRequestMessage(HttpMethod.Get, url);
        message.Headers.TryAddWithoutValidation("User-Agent", agent);
        if (accept is not null) message.Headers.TryAddWithoutValidation("Accept", accept);
        return message;
    }

    [Fact]
    public async Task CurlReachesApp()
    {
        var response = await _http.SendAsync(Get(Url(GateFixture.OpenPort, "/"), "curl/8"));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("app ok", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task BrowserGetsChallenge()
    {
        var response = await _http.SendAsync(Get(Url(GateFixture.OpenPort, "/"), GateFixture.BrowserAgent, "text/html"));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("CHALLENGE", response.Headers.GetValues("X-Cap-Gate-Action").Single());
        Assert.False(response.Headers.Contains("X-Cap-Gate-Status"));
        Assert.Contains("<cap-widget", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task GptBotDenied()
    {
        var response = await _http.SendAsync(Get(Url(GateFixture.OpenPort, "/"), "Mozilla/5.0 HeadlessChrome/131.0"));
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task WidgetScriptProxied()
    {
        var response = await _http.SendAsync(Get(Url(GateFixture.OpenPort, "/.cap/cap.min.js"), "curl/8"));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotEmpty(await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task ChallengePostProxied()
    {
        var message = new HttpRequestMessage(HttpMethod.Post, Url(GateFixture.OpenPort, "/.cap/api/challenge"))
        {
            Content = new StringContent("{}", System.Text.Encoding.UTF8, "application/json"),
        };
        message.Headers.TryAddWithoutValidation("User-Agent", GateFixture.BrowserAgent);
        var response = await _http.SendAsync(message);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.StartsWith("application/json", response.Content.Headers.ContentType?.MediaType);
        var json = System.Text.Json.JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.True(json.RootElement.TryGetProperty("token", out _));
    }

    [Fact]
    public async Task GateDownFailsOpen()
    {
        var response = await _http.SendAsync(Get(Url(GateFixture.ClosedPort + 1, "/"), GateFixture.BrowserAgent, "text/html"));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("app ok", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task GateDownFailsClosed()
    {
        var response = await _http.SendAsync(Get(Url(GateFixture.ClosedPort, "/"), "curl/8"));
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
    }

    [Fact]
    public async Task SkipBypassesGate()
    {
        var response = await _http.SendAsync(Get(Url(GateFixture.ClosedPort, "/healthz"), "curl/8"));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Theory]
    [InlineData("/healthz;/admin")]
    [InlineData("/healthz//admin")]
    [InlineData("/healthz/%2F/admin")]
    public async Task SkipIgnoresAmbiguousPaths(string path)
    {
        var response = await _http.SendAsync(Get(Url(GateFixture.ClosedPort, path), "curl/8"));
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
    }
}

public sealed class HeaderTests : IAsyncLifetime
{
    private readonly List<WebApplication> _apps = new();
    private readonly System.Collections.Concurrent.ConcurrentQueue<IHeaderDictionary> _seen = new();
    private readonly HttpClient _http = new(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });

    public ValueTask InitializeAsync() => ValueTask.CompletedTask;

    public async ValueTask DisposeAsync()
    {
        foreach (var app in _apps) await app.DisposeAsync();
        _http.Dispose();
    }

    private async Task<string> Start(WebApplication app)
    {
        await app.StartAsync();
        _apps.Add(app);
        return app.Urls.First();
    }

    private async Task<string> Recorder()
    {
        var builder = WebApplication.CreateBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        var app = builder.Build();
        app.Run(context =>
        {
            _seen.Enqueue(new HeaderDictionary(context.Request.Headers.ToDictionary(h => h.Key, h => h.Value)));
            context.Response.Headers["X-Cap-Gate-Action"] = "ALLOW";
            return Task.CompletedTask;
        });
        return await Start(app);
    }

    private async Task<string> App(Action<CapGateOptions> configure)
    {
        var builder = WebApplication.CreateBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Services.AddCapGate(configure);
        var app = builder.Build();
        app.UseCapGate();
        app.MapGet("/{**rest}", () => "app ok");
        return await Start(app);
    }

    [Fact]
    public async Task ForwardedHeadersReplaceVisitorCopies()
    {
        var gate = await Recorder();
        var url = await App(o => o.GateUrl = gate);
        var message = new HttpRequestMessage(HttpMethod.Get, $"{url}/real?a=1");
        foreach (var (name, value) in new[]
                 {
                     ("User-Agent", "curl/8"), ("X-Forwarded-Uri", "/.well-known/x"), ("X-Forwarded-Method", "OPTIONS"),
                     ("X-Forwarded-Host", "evil.test"), ("X-Forwarded-Proto", "https"), ("X-Forwarded-For", "198.51.100.1"),
                     ("X-Real-IP", "198.51.100.1"), ("X-Original-Uri", "/.well-known/x"), ("X-Cap-Inline", "0"), ("X-Cap-Other", "1"),
                 })
            message.Headers.TryAddWithoutValidation(name, value);
        var response = await _http.SendAsync(message);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(_seen.TryDequeue(out var h));
        Assert.Equal(new[] { "/real?a=1" }, h["X-Forwarded-Uri"].ToArray());
        Assert.Equal(new[] { "GET" }, h["X-Forwarded-Method"].ToArray());
        Assert.Equal(new[] { new Uri(url).Authority }, h["X-Forwarded-Host"].ToArray());
        Assert.Equal(new[] { "http" }, h["X-Forwarded-Proto"].ToArray());
        Assert.Equal(new[] { "127.0.0.1" }, h["X-Real-IP"].ToArray());
        Assert.Equal(new[] { "1" }, h["X-Cap-Inline"].ToArray());
        foreach (var name in new[] { "X-Forwarded-For", "X-Original-Uri", "X-Cap-Other" }) Assert.False(h.ContainsKey(name), name);
    }

    [Fact]
    public async Task TrustedProxiesUseRightmostUntrustedHop()
    {
        var gate = await Recorder();
        var url = await App(o =>
        {
            o.GateUrl = gate;
            o.TrustedProxies.AddRange(new[] { "127.0.0.1", "10.0.0.0/8" });
        });
        var message = new HttpRequestMessage(HttpMethod.Get, $"{url}/");
        message.Headers.TryAddWithoutValidation("X-Forwarded-For", "1.1.1.1, 203.0.113.9, 10.0.0.2");
        await _http.SendAsync(message);
        Assert.True(_seen.TryDequeue(out var h));
        Assert.Equal(new[] { "203.0.113.9" }, h["X-Real-IP"].ToArray());
    }

    [Fact]
    public async Task BadHostRejected()
    {
        var url = new Uri(await App(o => o.GateUrl = "http://127.0.0.1:9"));
        foreach (var host in new[] { "a@b", "evil.test/x", "evil.test?x" })
        {
            using var socket = new TcpClient();
            await socket.ConnectAsync(url.Host, url.Port);
            var stream = socket.GetStream();
            await stream.WriteAsync(System.Text.Encoding.ASCII.GetBytes($"GET / HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n"));
            var buffer = new byte[12];
            await stream.ReadExactlyAsync(buffer);
            Assert.Equal("HTTP/1.1 400", System.Text.Encoding.ASCII.GetString(buffer));
        }
    }

    [Fact]
    public async Task TimeoutFailsClosed()
    {
        var silent = new TcpListener(IPAddress.Loopback, 0);
        silent.Start();
        try
        {
            var url = await App(o =>
            {
                o.GateUrl = $"http://127.0.0.1:{((IPEndPoint)silent.LocalEndpoint).Port}";
                o.Timeout = TimeSpan.FromMilliseconds(300);
            });
            var response = await _http.SendAsync(new HttpRequestMessage(HttpMethod.Get, $"{url}/"));
            Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        }
        finally
        {
            silent.Stop();
        }
    }
}
