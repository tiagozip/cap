<?php

declare(strict_types=1);

namespace Cap\Gate\Tests;

use Cap\Gate\Client;
use Cap\Gate\Request;
use PHPUnit\Framework\TestCase;
use ReflectionMethod;

final class HeadersTest extends TestCase
{
    private static function forwarded(Client $client, Request $request, bool $keepRay = false): array
    {
        $headers = (new ReflectionMethod(Client::class, 'forwardHeaders'))->invoke($client, $request, $keepRay);
        $out = [];
        foreach ($headers as $line) {
            [$name, $value] = explode(':', $line, 2);
            $out[strtolower($name)][] = trim($value);
        }
        return $out;
    }

    public function testVisitorForwardedHeadersAreReplaced(): void
    {
        $request = new Request('GET', '/real?a=1', [
            'User-Agent' => ['curl/8'],
            'X-Forwarded-Uri' => ['/.well-known/x'],
            'x-forwarded-host' => ['evil.test'],
            'X-Forwarded-Proto' => ['https'],
            'X-Forwarded-For' => ['198.51.100.1'],
            'X-Real-IP' => ['198.51.100.1'],
            'X-Original-Uri' => ['/.well-known/x'],
            'X-Cap-Inline' => ['0'],
            'X-Cap-Ray' => ['0123456789abcdef'],
        ], '', '203.0.113.7', 'http', 'app.test');
        $headers = self::forwarded(new Client(), $request);

        $this->assertSame(['app.test'], $headers['x-forwarded-host']);
        $this->assertSame(['http'], $headers['x-forwarded-proto']);
        $this->assertSame(['203.0.113.7'], $headers['x-real-ip']);
        $this->assertSame(['curl/8'], $headers['user-agent']);
        foreach (['x-forwarded-uri', 'x-forwarded-for', 'x-original-uri', 'x-cap-inline', 'x-cap-ray'] as $name) {
            $this->assertArrayNotHasKey($name, $headers);
        }
        $this->assertSame(['0123456789abcdef'], self::forwarded(new Client(), $request, true)['x-cap-ray']);
    }

    public function testTrustedProxiesUseRightmostUntrustedHop(): void
    {
        $headers = ['X-Forwarded-For' => ['1.1.1.1, 203.0.113.9', '10.0.0.2']];
        $client = new Client(trustedProxies: ['127.0.0.0/8', '10.0.0.0/8']);

        $this->assertSame('203.0.113.9', $client->clientIp(new Request('GET', '/', $headers, '', '127.0.0.1')));
        $this->assertSame('198.51.100.4', $client->clientIp(new Request('GET', '/', $headers, '', '198.51.100.4')));
        $this->assertSame('127.0.0.1', (new Client())->clientIp(new Request('GET', '/', $headers, '', '127.0.0.1')));
    }

    public function testBadHostIsRejected(): void
    {
        $client = new Client('http://127.0.0.1:9', logger: static fn () => null);
        foreach (['a@b', 'evil.test/x', "evil.test\r\nx: y", 'a b'] as $host) {
            $this->assertSame(400, $client->check(new Request('GET', '/', [], '', '127.0.0.1', 'http', $host))?->status);
        }
    }
}
