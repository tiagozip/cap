=== Cap Gate ===
Contributors: tiago
Tags: bot protection, captcha, security, ai crawlers
Requires at least: 6.0
Tested up to: 6.7
Requires PHP: 8.1
Stable tag: 0.1.1
License: Apache-2.0
License URI: https://www.apache.org/licenses/LICENSE-2.0

Checks visitors with a Cap Gate running next to your site.

== Description ==

Cap Gate decides whether each visitor reaches the site, gets a proof-of-work check, or is blocked. This plugin asks a gate running on the same server or private network about every request.

It checks the front end, wp-login.php and wp-admin for anyone who isn't an admin. The REST API and XML-RPC are checked unless you turn them off. WP-Cron and logged-in admins in wp-admin are never checked.

== Installation ==

1. Start a Cap Gate on the same host or private network as WordPress.
2. Upload the cap-gate folder to wp-content/plugins/.
3. Activate the plugin.
4. Set the gate URL in Settings > Cap Gate.

== Frequently Asked Questions ==

= What happens when the gate is down? =

With fail open on, visitors reach the site when the gate can't be reached and a warning goes to the PHP error log. With it off, they get a 503. A gate that accepts the connection but times out always gets a 503.

= WordPress runs behind a reverse proxy. Which IP does the gate see? =

Add the proxy's IP or CIDR under Trusted proxies in Settings > Cap Gate. The plugin then takes the visitor IP from the rightmost X-Forwarded-For entry that isn't a trusted proxy.

== Changelog ==

= 0.1.1 =
* A path like /wp-login.php/wp-cron.php no longer skips the check.
* Skipped paths no longer match a path with .., // or encoded slashes in it.

= 0.1.0 =
* First release.
