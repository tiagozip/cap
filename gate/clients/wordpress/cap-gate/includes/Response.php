<?php

declare(strict_types=1);

namespace CapGate\WordPress;

final class Response
{
    public function __construct(
        public readonly int $status,
        public readonly array $headers,
        public readonly string $body,
    ) {
    }

    public function header(string $name): ?string
    {
        $name = strtolower($name);
        foreach ($this->headers as [$key, $value]) {
            if (strtolower($key) === $name) {
                return $value;
            }
        }
        return null;
    }

    public function isAllow(): bool
    {
        return strtoupper(trim((string) $this->header('X-Cap-Gate-Action'))) === 'ALLOW';
    }

    public function send(): void
    {
        if (!headers_sent()) {
            http_response_code($this->status);
            foreach ($this->headers as [$name, $value]) {
                header("$name: $value", false);
            }
        }
        echo $this->body;
    }
}
