<?php

declare(strict_types=1);

namespace Cap\Gate\Tests;

use PHPUnit\Framework\TestCase;

final class PlainPhpTest extends TestCase
{
    use GateBehavior;

    private const PORTS = ['live' => 18081, 'open' => 18082, 'closed' => 18083];

    private static array $servers = [];

    public static function setUpBeforeClass(): void
    {
        $env = [
            'live' => ['CAP_GATE_URL' => self::gateUrl()],
            'open' => ['CAP_GATE_URL' => self::downUrl()],
            'closed' => ['CAP_GATE_URL' => self::downUrl(), 'CAP_GATE_FAIL_OPEN' => 'false'],
        ];
        foreach (self::PORTS as $name => $port) {
            self::$servers[$name] = proc_open(
                [PHP_BINARY, '-S', "127.0.0.1:$port", __DIR__ . '/fixtures/index.php'],
                [['pipe', 'r'], ['file', '/dev/null', 'w'], ['file', '/dev/null', 'w']],
                $pipes,
                null,
                $env[$name] + getenv(),
            );
        }
        foreach (self::PORTS as $port) {
            for ($i = 0; $i < 50 && !@fsockopen('127.0.0.1', $port); $i++) {
                usleep(100000);
            }
        }
    }

    public static function tearDownAfterClass(): void
    {
        foreach (self::$servers as $server) {
            proc_terminate($server);
        }
    }

    protected function call(string $target, string $method, string $path, array $headers = [], string $body = ''): array
    {
        $curl = curl_init('http://127.0.0.1:' . self::PORTS[$target] . $path);
        $lines = [];
        foreach ($headers as $name => $value) {
            $lines[] = "$name: $value";
        }
        $responseHeaders = [];
        curl_setopt_array($curl, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_HTTPHEADER => $lines,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_HEADERFUNCTION => static function ($c, $line) use (&$responseHeaders) {
                if (str_contains($line, ':')) {
                    [$k, $v] = explode(':', $line, 2);
                    $responseHeaders[trim($k)] = trim($v);
                }
                return strlen($line);
            },
        ]);
        if ($body !== '') {
            curl_setopt($curl, CURLOPT_POSTFIELDS, $body);
        }
        $result = curl_exec($curl);
        return [curl_getinfo($curl, CURLINFO_RESPONSE_CODE), $responseHeaders, (string) $result];
    }
}
