<?php

declare(strict_types=1);

namespace Cap\Gate\Tests;

trait GateBehavior
{
    abstract protected function call(string $target, string $method, string $path, array $headers = [], string $body = ''): array;

    protected static function gateUrl(): string
    {
        return getenv('CAP_TEST_GATE_URL') ?: 'http://host.docker.internal:18931';
    }

    protected static function downUrl(): string
    {
        return getenv('CAP_TEST_DOWN_URL') ?: 'http://host.docker.internal:18939';
    }

    private static function header(array $headers, string $name): ?string
    {
        foreach ($headers as $key => $value) {
            if (strtolower((string) $key) === strtolower($name)) {
                return is_array($value) ? implode(', ', $value) : $value;
            }
        }
        return null;
    }

    public function testCurlReachesApp(): void
    {
        [$status, , $body] = $this->call('live', 'GET', '/hello?x=1', ['User-Agent' => 'curl/8.5.0', 'Accept' => '*/*']);
        $this->assertSame(200, $status);
        $this->assertStringStartsWith('app GET /hello?x=1', $body);
    }

    public function testBrowserGetsChallenge(): void
    {
        [$status, $headers, $body] = $this->call('live', 'GET', '/', [
            'User-Agent' => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'Accept' => 'text/html,application/xhtml+xml',
            'Accept-Language' => 'en-US,en;q=0.9',
        ]);
        $this->assertSame(200, $status);
        $this->assertSame('CHALLENGE', self::header($headers, 'X-Cap-Gate-Action'));
        $this->assertNull(self::header($headers, 'X-Cap-Gate-Status'));
        $this->assertStringContainsString('<cap-widget', $body);
    }

    public function testGptBotDenied(): void
    {
        [$status, , $body] = $this->call('live', 'GET', '/', ['User-Agent' => 'Mozilla/5.0 HeadlessChrome/131.0', 'Accept' => '*/*']);
        $this->assertSame(403, $status);
        $this->assertStringNotContainsString('app GET', $body);
    }

    public function testAssetPassthrough(): void
    {
        [$status, $headers, $body] = $this->call('live', 'GET', '/.cap/cap.min.js', ['User-Agent' => 'curl/8.5.0']);
        $this->assertSame(200, $status);
        $this->assertStringContainsString('javascript', (string) self::header($headers, 'Content-Type'));
        $this->assertGreaterThan(1000, strlen($body));
    }

    public function testPostPassthrough(): void
    {
        [$status, $headers, $body] = $this->call('live', 'POST', '/.cap/api/challenge', [
            'User-Agent' => 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'Content-Type' => 'application/json',
            'Accept' => 'application/json',
        ], '{}');
        $this->assertStringContainsString('json', (string) self::header($headers, 'Content-Type'));
        $this->assertIsArray(json_decode($body, true), "status $status body $body");
    }

    public function testSkipPath(): void
    {
        [$status, , $body] = $this->call('closed', 'GET', '/healthz', ['User-Agent' => 'Mozilla/5.0 HeadlessChrome/131.0']);
        $this->assertSame(200, $status);
        $this->assertStringStartsWith('app GET /healthz', $body);
    }

    public function testSkipIgnoresAmbiguousPaths(): void
    {
        foreach (['/healthz/../admin', '/healthz/%2e%2e/admin', '/healthz;/admin', '/healthz//admin'] as $path) {
            [$status] = $this->call('closed', 'GET', $path, ['User-Agent' => 'curl/8.5.0']);
            $this->assertSame(503, $status, $path);
        }
    }

    public function testFailOpen(): void
    {
        [$status, , $body] = $this->call('open', 'GET', '/', ['User-Agent' => 'Mozilla/5.0 HeadlessChrome/131.0']);
        $this->assertSame(200, $status);
        $this->assertStringStartsWith('app GET /', $body);
    }

    public function testFailClosed(): void
    {
        [$status] = $this->call('closed', 'GET', '/', ['User-Agent' => 'curl/8.5.0']);
        $this->assertSame(503, $status);
    }
}
