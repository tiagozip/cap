using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Cap.Gate;

public sealed class CapGateMiddleware(RequestDelegate next, IOptions<CapGateOptions> options, ILogger<CapGateMiddleware> logger)
{
    private static readonly HashSet<string> HopByHop = new(StringComparer.OrdinalIgnoreCase)
    {
        "connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer", "host",
    };

    private static readonly HashSet<string> ContentHeaders = new(StringComparer.OrdinalIgnoreCase)
    {
        "content-length", "content-type", "content-encoding", "content-language", "content-location",
        "content-md5", "content-range", "content-disposition", "expires", "last-modified", "allow",
    };

    private static readonly Regex ValidHost = new(@"\A(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]+)?\z", RegexOptions.CultureInvariant);
    private static readonly Regex Ambiguous = new(@"%(?:2f|5c|2e|3b)|\\|;|//|/\.{1,2}(?:/|$)", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);

    private readonly CapGateOptions _options = options.Value;

    private readonly IPNetwork[] _trusted = options.Value.TrustedProxies
        .Select(c => c.Trim())
        .Select(c => c.Contains('/') ? IPNetwork.Parse(c) : new IPNetwork(Unmap(IPAddress.Parse(c)), Unmap(IPAddress.Parse(c)).GetAddressBytes().Length * 8))
        .ToArray();

    public async Task InvokeAsync(HttpContext context)
    {
        var path = context.Request.Path.Value ?? "/";
        if (_options.Skip.Any(s => path.StartsWith(s, StringComparison.Ordinal)) && !Ambiguous.IsMatch(path))
        {
            await next(context);
            return;
        }
        var host = context.Request.Host.Value ?? "";
        if (host.Length > 0 && !ValidHost.IsMatch(host))
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            await context.Response.WriteAsync("bad request");
            return;
        }
        var client = context.RequestServices.GetRequiredService<CapGateClient>().Http;
        if (path.StartsWith(_options.Prefix, StringComparison.Ordinal))
        {
            await Proxy(context, client);
            return;
        }
        await Check(context, client);
    }

    private static bool Skippable(string name, bool keepRay) =>
        HopByHop.Contains(name) || name.StartsWith("proxy-", StringComparison.OrdinalIgnoreCase) ||
        name.Equals("forwarded", StringComparison.OrdinalIgnoreCase) ||
        name.Equals("x-real-ip", StringComparison.OrdinalIgnoreCase) ||
        name.StartsWith("x-forwarded-", StringComparison.OrdinalIgnoreCase) ||
        name.StartsWith("x-original-", StringComparison.OrdinalIgnoreCase) ||
        (name.StartsWith("x-cap-", StringComparison.OrdinalIgnoreCase) && !(keepRay && name.Equals("x-cap-ray", StringComparison.OrdinalIgnoreCase)));

    private static IPAddress Unmap(IPAddress ip) => ip.IsIPv4MappedToIPv6 ? ip.MapToIPv4() : ip;

    private bool Trusted(IPAddress ip) => _trusted.Any(n => n.Contains(ip));

    private string ClientIp(HttpContext context)
    {
        if (context.Connection.RemoteIpAddress is not { } peer) return "";
        var ip = Unmap(peer);
        if (!Trusted(ip)) return ip.ToString();
        var hops = context.Request.Headers["X-Forwarded-For"].SelectMany(v => (v ?? "").Split(',')).ToArray();
        for (var i = hops.Length - 1; i >= 0; i--)
        {
            if (!IPAddress.TryParse(hops[i].Trim(), out var hop)) break;
            ip = Unmap(hop);
            if (!Trusted(ip)) break;
        }
        return ip.ToString();
    }

    private static bool ConnectFailed(Exception e)
    {
        if (e is HttpRequestException { HttpRequestError: HttpRequestError.ConnectionError or HttpRequestError.NameResolutionError }) return true;
        for (Exception? inner = e; inner is not null; inner = inner.InnerException)
        {
            if (inner is SocketException { SocketErrorCode: SocketError.ConnectionRefused or SocketError.ConnectionReset or SocketError.HostNotFound }) return true;
        }
        return false;
    }

    private static string Uri(HttpRequest r) => $"{r.PathBase}{r.Path}{r.QueryString}";

    private static void Set(HttpRequestMessage message, string name, string value)
    {
        message.Headers.Remove(name);
        message.Headers.TryAddWithoutValidation(name, value);
    }

    private void Forwarded(HttpRequestMessage message, HttpContext context)
    {
        Set(message, "X-Forwarded-Proto", context.Request.IsHttps ? "https" : "http");
        Set(message, "X-Forwarded-Host", context.Request.Host.Value ?? "");
        Set(message, "X-Real-IP", ClientIp(context));
    }

    private async Task Proxy(HttpContext context, HttpClient client)
    {
        var request = context.Request;
        using var message = new HttpRequestMessage(new HttpMethod(request.Method), Uri(request));
        var hasBody = request.ContentLength > 0 || request.Headers.ContainsKey("Transfer-Encoding");
        if (hasBody) message.Content = new StreamContent(request.Body);
        foreach (var (name, values) in request.Headers)
        {
            if (Skippable(name, true)) continue;
            if (ContentHeaders.Contains(name))
            {
                message.Content?.Headers.TryAddWithoutValidation(name, values.ToArray());
                continue;
            }
            message.Headers.TryAddWithoutValidation(name, values.ToArray());
        }
        if (request.Host.HasValue) message.Headers.Host = request.Host.Value;
        Forwarded(message, context);
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
        cts.CancelAfter(_options.Timeout);
        HttpResponseMessage response;
        try
        {
            response = await client.SendAsync(message, HttpCompletionOption.ResponseHeadersRead, cts.Token);
        }
        catch (Exception e) when (!context.RequestAborted.IsCancellationRequested)
        {
            logger.LogWarning(e, "cap gate unreachable");
            context.Response.StatusCode = StatusCodes.Status502BadGateway;
            await context.Response.WriteAsync("cap gate unavailable");
            return;
        }
        using (response) await Relay(context, response);
    }

    private async Task Check(HttpContext context, HttpClient client)
    {
        var request = context.Request;
        using var message = new HttpRequestMessage(HttpMethod.Get, $"{_options.Prefix}check");
        foreach (var (name, values) in request.Headers)
        {
            if (Skippable(name, false) || name.Equals("content-length", StringComparison.OrdinalIgnoreCase) || name.Equals("content-type", StringComparison.OrdinalIgnoreCase)) continue;
            message.Headers.TryAddWithoutValidation(name, values.ToArray());
        }
        Forwarded(message, context);
        Set(message, "X-Cap-Inline", "1");
        Set(message, "X-Forwarded-Method", request.Method);
        Set(message, "X-Forwarded-Uri", Uri(request));
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
        cts.CancelAfter(_options.Timeout);
        HttpResponseMessage response;
        try
        {
            response = await client.SendAsync(message, HttpCompletionOption.ResponseHeadersRead, cts.Token);
        }
        catch (Exception e) when (!context.RequestAborted.IsCancellationRequested)
        {
            if (e is OperationCanceledException)
            {
                logger.LogWarning(e, "cap gate timed out, answering 503");
                context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                await context.Response.WriteAsync("service unavailable");
                return;
            }
            if (!_options.FailOpen || !ConnectFailed(e))
            {
                logger.LogWarning(e, "cap gate unreachable, answering 503");
                context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                await context.Response.WriteAsync("service unavailable");
                return;
            }
            logger.LogWarning(e, "cap gate unreachable, failing open");
            await next(context);
            return;
        }
        using (response)
        {
            if (response.Headers.TryGetValues("X-Cap-Gate-Action", out var action) &&
                string.Equals(action.FirstOrDefault(), "ALLOW", StringComparison.OrdinalIgnoreCase))
            {
                await next(context);
                return;
            }
            await Relay(context, response);
        }
    }

    private static async Task Relay(HttpContext context, HttpResponseMessage response)
    {
        var target = context.Response;
        target.StatusCode = response.Headers.TryGetValues("X-Cap-Gate-Status", out var gateStatus) &&
            int.TryParse(gateStatus.FirstOrDefault(), NumberStyles.None, CultureInfo.InvariantCulture, out var status) &&
            status is >= 100 and <= 599
                ? status
                : (int)response.StatusCode;
        foreach (var (name, values) in response.Headers.Concat(response.Content.Headers))
        {
            if (name.Equals("x-cap-gate-status", StringComparison.OrdinalIgnoreCase) ||
                name.Equals("transfer-encoding", StringComparison.OrdinalIgnoreCase) ||
                name.Equals("connection", StringComparison.OrdinalIgnoreCase) ||
                name.Equals("keep-alive", StringComparison.OrdinalIgnoreCase)) continue;
            target.Headers[name] = values.ToArray();
        }
        context.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();
        await response.Content.CopyToAsync(target.Body, context.RequestAborted);
    }
}
