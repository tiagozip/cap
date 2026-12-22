# Cap Gate client protocol

A client is a small middleware for a web framework that isn't JavaScript. Cap Gate runs next to the app as its own process, and the client asks it about each request.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| gate URL | `http://127.0.0.1:8923` | Where the gate listens. Env var `CAP_GATE_URL`. |
| prefix | `/.cap/` | The gate's path prefix. Env var `CAP_GATE_PREFIX`. |
| timeout | 3 seconds | For the check call. |
| fail open | `true` | When the gate can't be reached, let the request through and log a warning. `false` answers 503 instead. |
| skip | none | Optional list of path prefixes to never check, for health checks. A path with a `.` or `..` segment, `//`, `;`, a backslash, or an encoded `/`, `\`, `.` or `;` is always checked, because the app may resolve it to another page. |
| trusted proxies | none | CIDRs or IPs of the app's own reverse proxies. When the peer is in the list, the client IP is the rightmost `X-Forwarded-For` entry that isn't. Never the leftmost. |

## Per request

Before either step, answer 400 if the `Host` isn't empty and doesn't match `^[A-Za-z0-9.-]+(:\d+)?$` or a bracketed IPv6 address with an optional port. In both steps, drop any `X-Forwarded-*`, `X-Real-IP`, `X-Original-*`, `Forwarded` and `X-Cap-*` header the visitor sent, except `X-Cap-Ray` in step 1, and replace it with the client's own value.

1. If the request path starts with the prefix, proxy it to the gate unchanged: same method, path, query, headers and body. Add `X-Forwarded-Proto`, `X-Forwarded-Host` and `X-Real-IP`. Send the gate's response back as is: status, every header including each `Set-Cookie` separately, and the body. Don't follow redirects. If the client has to read the whole body before sending it, answer 413 past 64 KB, which is the most the gate accepts.
2. Otherwise send `GET {gate URL}{prefix}check` with:
   - every header of the original request, minus hop-by-hop headers (`connection`, `keep-alive`, `transfer-encoding`, `upgrade`, `te`, `trailer`, `proxy-*`), `content-length` and `content-type`
   - `X-Cap-Inline: 1`
   - `X-Forwarded-Method`: the original method
   - `X-Forwarded-Proto`: `http` or `https`
   - `X-Forwarded-Host`: the original `Host`
   - `X-Forwarded-Uri`: the original path and query
   - `X-Real-IP`: the client IP as the framework sees it
   No body. Don't follow redirects.
3. If the response has `X-Cap-Gate-Action: ALLOW`, hand the request to the app.
4. Otherwise send the gate's response to the visitor as is, like step 1. It's the verification page, a deny page or a 401. The gate answers a verification page with status 401 so forward auth proxies can't mistake it for an allow, and puts the real status in `X-Cap-Gate-Status`: when that header holds an integer from 100 to 599, use it as the status and don't forward the header to the visitor.
5. If the gate can't be reached at all, because the connection was refused, DNS failed or the connection was reset before a response, follow the fail open setting. A timeout always answers 503, so a visitor who slows the gate down can't get through.

The gate trusts `X-Forwarded-*` and `X-Real-IP` only from private and loopback addresses, so run it on the same host or private network. Every client keeps one pooled HTTP connection to the gate.

## Testing a client

Start a real gate for the test:

```bash
CAP_GATE_SECRET=test-secret-0123456789abcdef0123456789 CAP_POLICY=gate/clients/test-policy.yaml BIND=127.0.0.1:<port> TARGET=http://127.0.0.1:9 bun gate/src/cli.js
```

Each client's tests check that:

- `curl/8` reaches the app
- a browser user agent with `Accept: text/html` gets status 200, `X-Cap-Gate-Action: CHALLENGE` and HTML containing `<cap-widget`
- `Mozilla/5.0 HeadlessChrome/131.0` gets 403
- `GET {prefix}cap.min.js` comes back from the gate with status 200
- `POST {prefix}api/challenge` returns JSON, so request bodies and methods pass through
- the gate being down lets requests through with fail open, and returns 503 without it
