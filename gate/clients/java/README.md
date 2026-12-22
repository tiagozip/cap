# cap-gate for Java

Jakarta Servlet filter that sends each request to a Cap Gate running next to your app and lets it through, challenges it or blocks it. It works in Spring Boot 3, Tomcat 10+ and Jetty 12 on Java 17 or newer.

## Install

Clone the repository and run `./mvnw install -DskipTests` in this folder, then add:

```xml
<dependency>
  <groupId>dev.trycap</groupId>
  <artifactId>cap-gate</artifactId>
  <version>0.1.1</version>
</dependency>
```

## Spring Boot

Set the gate URL and the auto-configuration registers the filter ahead of everything else:

```properties
cap.gate.url=http://127.0.0.1:8923
cap.gate.skip=/actuator/health
```

## Other servlet containers

```java
CapGateOptions options = new CapGateOptions().setGateUrl("http://127.0.0.1:8923");
context.addFilter("capGate", new CapGateFilter(options)).addMappingForUrlPatterns(null, false, "/*");
```

In `web.xml`, register `dev.trycap.gate.CapGateFilter` on `/*` and pass the settings as init params.

## Settings

| Spring property | Init param | Env var | Default | Notes |
| --- | --- | --- | --- | --- |
| `cap.gate.url` | `gateUrl` | `CAP_GATE_URL` | `http://127.0.0.1:8923` | Spring Boot only registers the filter when this is set. |
| `cap.gate.prefix` | `prefix` | `CAP_GATE_PREFIX` | `/.cap/` | Requests under this path go straight to the gate. |
| `cap.gate.timeout` | `timeoutMillis` | | `3s` | |
| `cap.gate.fail-open` | `failOpen` | | `true` | With `false`, the app answers 503 when the gate can't be reached. A gate that accepts the connection but times out always gets a 503. |
| `cap.gate.skip` | `skip` | | none | Comma-separated path prefixes that are never checked. `/up` also skips `/upload`. |
| `cap.gate.trusted-proxies` | `trustedProxies` | | none | Comma-separated CIDRs or IPs of your own reverse proxies. When the peer is in this list, the client IP is the rightmost `X-Forwarded-For` entry that isn't. |
| `cap.gate.order` | | | `Integer.MIN_VALUE + 10` | Filter order in Spring Boot. |

## Running the gate

The gate trusts `X-Real-IP` and `X-Forwarded-*` only from loopback and private addresses, so run it on the same host or private network as the app.

The filter drops any `X-Forwarded-*`, `X-Real-IP`, `X-Original-*`, `Forwarded` and `X-Cap-*` header the visitor sent before it sets its own, and answers 400 to a `Host` that isn't a hostname or IP with an optional port. If the servlet container already rewrites `getRemoteAddr()` from a trusted proxy, such as Tomcat's `RemoteIpValve`, leave `trusted-proxies` empty.

## Building

```bash
./mvnw test
```

The tests expect a gate on `127.0.0.1:18945`, or on `CAP_TEST_GATE`.
