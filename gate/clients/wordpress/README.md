# Cap Gate for WordPress

WordPress plugin that checks visitors with a Cap Gate running next to the site.

The gate must run on the same host or private network as WordPress, because it only trusts `X-Forwarded-*` and `X-Real-IP` from private and loopback addresses.

## Install

1. Copy the `cap-gate` folder to `wp-content/plugins/`.
2. Activate it in Plugins, or run `wp plugin activate cap-gate`.
3. Set the gate URL in Settings > Cap Gate.

No Composer step is needed. The plugin needs PHP 8.1 or newer with the curl extension.

## What it checks

- The front end, `wp-login.php` including form posts, and `wp-admin` for anyone who isn't an admin.
- The REST API and XML-RPC, unless you turn them off in the settings.
- It never checks WP-Cron, WP-CLI or logged-in admins in `wp-admin`.

Requests to `/.cap/` are sent to the gate on `plugins_loaded`, before themes load.

## Settings

| Setting | Default |
| --- | --- |
| Gate URL | `CAP_GATE_URL` env var, or `http://127.0.0.1:8923` |
| Fail open | on |
| Skip paths | none |
| Trusted proxies | none |
| Protect REST API | on |
| Protect XML-RPC | on |

The prefix comes from the `CAP_GATE_PREFIX` env var and defaults to `/.cap/`.

Fail open only covers a gate that can't be reached. A gate that accepts the connection but times out always gets a 503.

Trusted proxies is a list of CIDRs or IPs of your own reverse proxies, one per line. When `REMOTE_ADDR` is in the list, the visitor IP is the rightmost `X-Forwarded-For` entry that isn't. Leave it empty when visitors connect to WordPress directly.

The plugin drops any `X-Forwarded-*`, `X-Real-IP`, `X-Original-*`, `Forwarded` and `X-Cap-*` header the visitor sent before it sets its own, and answers 400 to a `Host` that isn't a hostname or IP with an optional port.

## Local test

```bash
docker compose -p capgatewp up -d db wordpress
docker compose -p capgatewp run --rm cli wp core install --url=http://localhost:18990 --title=test --admin_user=admin --admin_email=a@example.test --skip-email
docker compose -p capgatewp run --rm cli wp plugin activate cap-gate
docker compose -p capgatewp down -v
```
