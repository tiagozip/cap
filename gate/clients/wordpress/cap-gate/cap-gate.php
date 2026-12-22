<?php
/**
 * Plugin Name: Cap Gate
 * Description: Checks visitors with a Cap Gate running next to WordPress before the site loads.
 * Version: 0.1.1
 * Requires at least: 6.0
 * Requires PHP: 8.1
 * License: Apache-2.0
 * Text Domain: cap-gate
 */

declare(strict_types=1);

namespace CapGate\WordPress;

if (!defined('ABSPATH')) {
    exit;
}

require_once __DIR__ . '/includes/Request.php';
require_once __DIR__ . '/includes/Response.php';
require_once __DIR__ . '/includes/Client.php';

const OPTION = 'cap_gate';

function settings(): array
{
    $saved = get_option(OPTION, []);
    return array_merge([
        'url' => getenv('CAP_GATE_URL') ?: Client::DEFAULT_URL,
        'fail_open' => true,
        'skip' => '',
        'trusted_proxies' => '',
        'protect_rest' => true,
        'protect_xmlrpc' => true,
    ], is_array($saved) ? $saved : []);
}

function client(): Client
{
    static $client = null;
    if ($client === null) {
        $settings = settings();
        $make = static fn (array $proxies) => new Client(
            $settings['url'],
            getenv('CAP_GATE_PREFIX') ?: null,
            3.0,
            (bool) $settings['fail_open'],
            Client::list($settings['skip']),
            trustedProxies: $proxies,
        );
        try {
            $client = $make(Client::list($settings['trusted_proxies']));
        } catch (\InvalidArgumentException $e) {
            error_log('cap gate: ' . $e->getMessage());
            $client = $make([]);
        }
    }
    return $client;
}

function respond(?Response $response): void
{
    if ($response === null) {
        return;
    }
    $response->send();
    exit;
}

function passthrough(): void
{
    if (PHP_SAPI === 'cli') {
        return;
    }
    $request = Request::fromGlobals();
    if (client()->isGatePath($request->path())) {
        respond(client()->passthrough($request));
    }
}

function exempt(string $path): bool
{
    $settings = settings();
    if (PHP_SAPI === 'cli' || wp_doing_cron()) {
        return true;
    }
    if ((is_admin() || wp_doing_ajax()) && current_user_can('manage_options')) {
        return true;
    }
    $route = $_GET['rest_route'] ?? '';
    $rest = ($GLOBALS['pagenow'] ?? '') === 'index.php'
        && (str_starts_with($path, '/' . rest_get_url_prefix() . '/') || (is_string($route) && $route !== ''));
    if ($rest && !$settings['protect_rest']) {
        return true;
    }
    $xmlrpc = defined('XMLRPC_REQUEST') && XMLRPC_REQUEST;
    return $xmlrpc && !$settings['protect_xmlrpc'];
}

function check(): void
{
    $request = Request::fromGlobals();
    $path = $request->path();
    if (client()->isGatePath($path) || client()->isSkipped($path) || exempt($path)) {
        return;
    }
    respond(client()->check($request));
}

add_action('plugins_loaded', __NAMESPACE__ . '\passthrough', -1000);
add_action('init', __NAMESPACE__ . '\check', -1000);

add_action('admin_init', static function (): void {
    register_setting('cap_gate', OPTION, [
        'type' => 'array',
        'sanitize_callback' => static fn ($input) => [
            'url' => esc_url_raw(trim((string) ($input['url'] ?? ''))) ?: Client::DEFAULT_URL,
            'fail_open' => !empty($input['fail_open']),
            'skip' => sanitize_textarea_field((string) ($input['skip'] ?? '')),
            'trusted_proxies' => sanitize_textarea_field((string) ($input['trusted_proxies'] ?? '')),
            'protect_rest' => !empty($input['protect_rest']),
            'protect_xmlrpc' => !empty($input['protect_xmlrpc']),
        ],
    ]);
});

add_action('admin_menu', static function (): void {
    add_options_page('Cap Gate', 'Cap Gate', 'manage_options', 'cap-gate', __NAMESPACE__ . '\settings_page');
});

function settings_page(): void
{
    $s = settings();
    $name = OPTION;
    ?>
    <div class="wrap">
        <h1>Cap Gate</h1>
        <form method="post" action="options.php">
            <?php settings_fields('cap_gate'); ?>
            <table class="form-table" role="presentation">
                <tr>
                    <th scope="row"><label for="cap-gate-url">Gate URL</label></th>
                    <td><input id="cap-gate-url" class="regular-text code" type="url" name="<?php echo esc_attr($name); ?>[url]" value="<?php echo esc_attr($s['url']); ?>"></td>
                </tr>
                <tr>
                    <th scope="row">Fail open</th>
                    <td>
                        <label><input type="checkbox" name="<?php echo esc_attr($name); ?>[fail_open]" value="1" <?php checked($s['fail_open']); ?>> Let visitors through when the gate can't be reached</label>
                        <p class="description">A gate that accepts the connection but times out always gets a 503.</p>
                    </td>
                </tr>
                <tr>
                    <th scope="row"><label for="cap-gate-skip">Skip paths</label></th>
                    <td>
                        <textarea id="cap-gate-skip" class="large-text code" rows="4" name="<?php echo esc_attr($name); ?>[skip]"><?php echo esc_textarea($s['skip']); ?></textarea>
                        <p class="description">One path prefix per line, such as /healthz. /up also skips /upload.</p>
                    </td>
                </tr>
                <tr>
                    <th scope="row"><label for="cap-gate-trusted-proxies">Trusted proxies</label></th>
                    <td>
                        <textarea id="cap-gate-trusted-proxies" class="large-text code" rows="3" name="<?php echo esc_attr($name); ?>[trusted_proxies]"><?php echo esc_textarea($s['trusted_proxies']); ?></textarea>
                        <p class="description">CIDRs or IPs of your own reverse proxies, one per line. The visitor IP is then read from X-Forwarded-For.</p>
                    </td>
                </tr>
                <tr>
                    <th scope="row">Protect</th>
                    <td>
                        <label><input type="checkbox" name="<?php echo esc_attr($name); ?>[protect_rest]" value="1" <?php checked($s['protect_rest']); ?>> REST API</label><br>
                        <label><input type="checkbox" name="<?php echo esc_attr($name); ?>[protect_xmlrpc]" value="1" <?php checked($s['protect_xmlrpc']); ?>> XML-RPC</label>
                    </td>
                </tr>
            </table>
            <?php submit_button(); ?>
        </form>
    </div>
    <?php
}
