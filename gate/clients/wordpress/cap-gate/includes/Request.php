<?php

declare(strict_types=1);

namespace CapGate\WordPress;

final class Request
{
    public function __construct(
        public readonly string $method,
        public readonly string $uri,
        public readonly array $headers,
        public readonly string $body = '',
        public readonly string $clientIp = '',
        public readonly string $scheme = 'http',
        public readonly string $host = '',
    ) {
    }

    public function path(): string
    {
        return explode('?', $this->uri, 2)[0];
    }

    public static function fromGlobals(?array $server = null, ?string $body = null): self
    {
        $server ??= $_SERVER;
        $headers = [];
        foreach ($server as $key => $value) {
            if (str_starts_with($key, 'HTTP_')) {
                $headers[str_replace('_', '-', strtolower(substr($key, 5)))] = [(string) $value];
            }
        }
        foreach (['CONTENT_TYPE' => 'content-type', 'CONTENT_LENGTH' => 'content-length'] as $key => $name) {
            if (isset($server[$key]) && $server[$key] !== '') {
                $headers[$name] = [(string) $server[$key]];
            }
        }
        $https = $server['HTTPS'] ?? '';
        $scheme = ($https !== '' && strtolower((string) $https) !== 'off') ? 'https' : 'http';
        $method = strtoupper($server['REQUEST_METHOD'] ?? 'GET');
        $hasBody = !in_array($method, ['GET', 'HEAD'], true);

        return new self(
            $method,
            $server['REQUEST_URI'] ?? '/',
            $headers,
            $body ?? ($hasBody ? (string) file_get_contents('php://input') : ''),
            (string) ($server['REMOTE_ADDR'] ?? ''),
            $scheme,
            (string) ($server['HTTP_HOST'] ?? $server['SERVER_NAME'] ?? ''),
        );
    }
}
