# Cap.Gate for ASP.NET Core

ASP.NET Core middleware that sends each request to a Cap Gate running next to your app and lets it through, challenges it or blocks it.

## Install

```bash
dotnet add reference ../cap/gate/clients/dotnet/src/Cap.Gate/Cap.Gate.csproj
```

## Minimal API

```csharp
using Cap.Gate;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddCapGate(o => o.Skip.Add("/healthz"));

var app = builder.Build();
app.UseCapGate();
app.MapGet("/", () => "hello");
app.Run();
```

Call `UseCapGate()` before the endpoints it should protect.

## Settings

The `CapGate` configuration section overrides the env vars, and the `AddCapGate` callback overrides both.

```json
{
  "CapGate": {
    "GateUrl": "http://127.0.0.1:8923",
    "Skip": ["/healthz"]
  }
}
```

| Key | Env var | Default | Notes |
| --- | --- | --- | --- |
| `GateUrl` | `CAP_GATE_URL` | `http://127.0.0.1:8923` | |
| `Prefix` | `CAP_GATE_PREFIX` | `/.cap/` | Requests under this path go straight to the gate. |
| `Timeout` | | `00:00:03` | |
| `FailOpen` | | `true` | With `false`, the app answers 503 when the gate can't be reached. A gate that accepts the connection but times out always gets a 503. |
| `Skip` | | none | Path prefixes that are never checked. `/up` also skips `/upload`. |
| `TrustedProxies` | | none | CIDRs or IPs of your own reverse proxies. When the peer is in this list, the client IP is the rightmost `X-Forwarded-For` entry that isn't. |

## Running the gate

The gate trusts `X-Real-IP` and `X-Forwarded-*` only from loopback and private addresses, so run it on the same host or private network as the app.

The middleware drops any `X-Forwarded-*`, `X-Real-IP`, `X-Original-*`, `Forwarded` and `X-Cap-*` header the visitor sent before it sets its own, and answers 400 to a `Host` that isn't a hostname or IP with an optional port. If `UseForwardedHeaders` already sets `RemoteIpAddress` from your proxy, leave `TrustedProxies` empty.

## Testing

```bash
dotnet test
```

The tests start their own gate with `bun` on port 18951.
