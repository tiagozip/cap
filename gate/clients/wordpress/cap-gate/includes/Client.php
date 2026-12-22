<?php

declare(strict_types=1);

namespace CapGate\WordPress;

use CurlHandle;

final class Client
{
    public const DEFAULT_URL = 'http://127.0.0.1:8923';
    public const DEFAULT_PREFIX = '/.cap/';

    private const DROP_REQUEST = [
        'connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'te', 'trailer',
        'content-length', 'content-type', 'host', 'expect',
    ];

    private const DROP_RESPONSE = ['connection', 'keep-alive', 'transfer-encoding', 'content-length', 'trailer', 'upgrade'];

    private const UNREACHABLE = [CURLE_COULDNT_RESOLVE_HOST, CURLE_COULDNT_CONNECT, CURLE_GOT_NOTHING, CURLE_SEND_ERROR, CURLE_RECV_ERROR];

    private static array $handles = [];

    public readonly string $gateUrl;
    public readonly string $prefix;
    public readonly array $trustedProxies;
    private $logger;

    public function __construct(
        ?string $gateUrl = null,
        ?string $prefix = null,
        public readonly float $timeout = 3.0,
        public readonly bool $failOpen = true,
        public readonly array $skip = [],
        ?callable $logger = null,
        array $trustedProxies = [],
    ) {
        $this->gateUrl = rtrim($gateUrl ?: self::DEFAULT_URL, '/');
        $prefix = $prefix ?: self::DEFAULT_PREFIX;
        $this->prefix = '/' . trim($prefix, '/') . '/';
        $this->logger = $logger ?? static fn (string $message) => error_log($message);
        $this->trustedProxies = array_map(static function (string $cidr): array {
            [$ip, $bits] = array_pad(explode('/', $cidr, 2), 2, null);
            $packed = self::pack($ip);
            $max = $packed === null ? 0 : strlen($packed) * 8;
            if ($packed === null || ($bits !== null && (!ctype_digit($bits) || (int) $bits > $max))) {
                throw new \InvalidArgumentException("Invalid trusted proxy: $cidr");
            }
            return [$packed, $bits === null ? $max : (int) $bits];
        }, $trustedProxies);
    }

    public static function fromEnv(array $options = []): self
    {
        $env = static fn (string $name) => ($value = getenv($name)) === false || $value === '' ? null : $value;

        return new self(
            $options['gate_url'] ?? $env('CAP_GATE_URL'),
            $options['prefix'] ?? $env('CAP_GATE_PREFIX'),
            (float) ($options['timeout'] ?? 3.0),
            (bool) ($options['fail_open'] ?? true),
            self::list($options['skip'] ?? []),
            $options['logger'] ?? null,
            self::list($options['trusted_proxies'] ?? $env('CAP_GATE_TRUSTED_PROXIES')),
        );
    }

    public static function list(array|string|null $value): array
    {
        $items = is_array($value) ? $value : preg_split('/[\s,]+/', (string) $value);
        return array_values(array_filter(array_map('trim', $items), static fn ($item) => $item !== ''));
    }

    public function isGatePath(string $path): bool
    {
        return str_starts_with($path, $this->prefix);
    }

    public function isSkipped(string $path): bool
    {
        if (preg_match('#%(?:2f|5c|2e|3b)|\\\\|;|//|/\.{1,2}(?:/|$)#i', $path)) {
            return false;
        }
        foreach ($this->skip as $prefix) {
            if (str_starts_with($path, $prefix)) {
                return true;
            }
        }
        return false;
    }

    public function handle(Request $request): ?Response
    {
        $path = $request->path();
        if ($this->isGatePath($path)) {
            return $this->passthrough($request);
        }
        if ($this->isSkipped($path)) {
            return null;
        }
        return $this->check($request);
    }

    public function check(Request $request): ?Response
    {
        if (!self::validHost($request->host)) {
            return self::badRequest();
        }
        $headers = $this->forwardHeaders($request, false);
        $headers[] = 'X-Cap-Inline: 1';
        $headers[] = "X-Forwarded-Method: {$request->method}";
        $headers[] = "X-Forwarded-Uri: {$request->uri}";

        $response = $this->send('GET', $this->gateUrl . $this->prefix . 'check', $headers, null);
        if ($response === false) {
            return $this->failOpen ? null : self::unavailable();
        }
        return $response->isAllow() ? null : $response;
    }

    public function passthrough(Request $request): Response
    {
        if (!self::validHost($request->host)) {
            return self::badRequest();
        }
        $headers = $this->forwardHeaders($request, true);
        foreach (self::values($request->headers, 'content-type') as $value) {
            $headers[] = "Content-Type: $value";
        }
        $body = in_array($request->method, ['GET', 'HEAD'], true) && $request->body === '' ? null : $request->body;

        return $this->send($request->method, $this->gateUrl . $request->uri, $headers, $body) ?: self::unavailable();
    }

    public function clientIp(Request $request): string
    {
        $peer = self::pack($request->clientIp);
        if ($peer === null || !$this->trusted($peer)) {
            return $request->clientIp;
        }
        $ip = $peer;
        $hops = explode(',', implode(',', self::values($request->headers, 'x-forwarded-for')));
        foreach (array_reverse($hops) as $hop) {
            $hop = self::pack(trim($hop));
            if ($hop === null) {
                break;
            }
            $ip = $hop;
            if (!$this->trusted($ip)) {
                break;
            }
        }
        return (string) inet_ntop($ip);
    }

    private function trusted(string $ip): bool
    {
        foreach ($this->trustedProxies as [$net, $bits]) {
            if (strlen($net) !== strlen($ip)) {
                continue;
            }
            $bytes = intdiv($bits, 8);
            $rest = $bits % 8;
            if (substr($ip, 0, $bytes) !== substr($net, 0, $bytes)) {
                continue;
            }
            if ($rest === 0 || ((ord($ip[$bytes]) ^ ord($net[$bytes])) >> (8 - $rest)) === 0) {
                return true;
            }
        }
        return false;
    }

    private static function pack(string $ip): ?string
    {
        $packed = @inet_pton($ip);
        if ($packed === false) {
            return null;
        }
        if (strlen($packed) === 16 && str_starts_with($packed, str_repeat("\0", 10) . "\xff\xff")) {
            return substr($packed, 12);
        }
        return $packed;
    }

    private static function validHost(string $host): bool
    {
        return $host === '' || preg_match('/^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]+)?$/D', $host) === 1;
    }

    private function forwardHeaders(Request $request, bool $keepRay): array
    {
        $out = [];
        foreach ($request->headers as $name => $values) {
            $lower = strtolower((string) $name);
            if (in_array($lower, self::DROP_REQUEST, true) || str_starts_with($lower, 'proxy-')
                || in_array($lower, ['forwarded', 'x-real-ip'], true)
                || str_starts_with($lower, 'x-forwarded-') || str_starts_with($lower, 'x-original-')
                || (str_starts_with($lower, 'x-cap-') && !($keepRay && $lower === 'x-cap-ray'))) {
                continue;
            }
            foreach ((array) $values as $value) {
                $out[] = "$name: $value";
            }
        }
        $out[] = 'X-Forwarded-Proto: ' . ($request->scheme === 'https' ? 'https' : 'http');
        $out[] = "X-Forwarded-Host: {$request->host}";
        $out[] = 'X-Real-IP: ' . $this->clientIp($request);
        $out[] = 'Expect:';
        return $out;
    }

    private static function values(array $headers, string $name): array
    {
        foreach ($headers as $key => $values) {
            if (strtolower((string) $key) === $name) {
                return (array) $values;
            }
        }
        return [];
    }

    private function connection(): CurlHandle
    {
        return self::$handles[$this->gateUrl] ??= curl_init();
    }

    private function send(string $method, string $url, array $headers, ?string $body): Response|false
    {
        $curl = $this->connection();
        curl_reset($curl);
        $status = 0;
        $gateStatus = null;
        $responseHeaders = [];
        curl_setopt_array($curl, [
            CURLOPT_URL => $url,
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_NOBODY => $method === 'HEAD',
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,
            CURLOPT_CONNECTTIMEOUT_MS => (int) ($this->timeout * 1000),
            CURLOPT_TIMEOUT_MS => (int) ($this->timeout * 1000),
            CURLOPT_HEADERFUNCTION => static function ($curl, string $line) use (&$status, &$gateStatus, &$responseHeaders): int {
                if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $match)) {
                    $status = (int) $match[1];
                    $gateStatus = null;
                    $responseHeaders = [];
                } elseif (str_contains($line, ':')) {
                    [$name, $value] = explode(':', $line, 2);
                    if (strtolower(trim($name)) === 'x-cap-gate-status') {
                        $gateStatus = trim($value);
                    } elseif (!in_array(strtolower(trim($name)), self::DROP_RESPONSE, true)) {
                        $responseHeaders[] = [trim($name), trim($value)];
                    }
                }
                return strlen($line);
            },
        ]);
        if ($body !== null) {
            curl_setopt($curl, CURLOPT_POSTFIELDS, $body);
        }
        $result = curl_exec($curl);
        if ($result === false || $status === 0) {
            $errno = curl_errno($curl);
            if ($errno === CURLE_OPERATION_TIMEDOUT) {
                ($this->logger)("cap gate: {$this->gateUrl} timed out: " . curl_error($curl));
                return self::unavailable();
            }
            ($this->logger)("cap gate: {$this->gateUrl} unreachable: " . curl_error($curl));
            return in_array($errno, self::UNREACHABLE, true) ? false : self::unavailable();
        }
        if ($gateStatus !== null && preg_match('/^\d{3}$/', $gateStatus) && (int) $gateStatus >= 100 && (int) $gateStatus <= 599) {
            $status = (int) $gateStatus;
        }
        return new Response($status, $responseHeaders, (string) $result);
    }

    private static function badRequest(): Response
    {
        return new Response(400, [['Content-Type', 'text/plain; charset=utf-8'], ['Cache-Control', 'no-store']], 'Bad request');
    }

    private static function unavailable(): Response
    {
        return new Response(503, [['Content-Type', 'text/plain; charset=utf-8'], ['Cache-Control', 'no-store']], 'Service unavailable');
    }
}
