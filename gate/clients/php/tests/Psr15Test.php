<?php

declare(strict_types=1);

namespace Cap\Gate\Tests;

use Cap\Gate\Client;
use Cap\Gate\Psr15\CapGateMiddleware;
use Nyholm\Psr7\Factory\Psr17Factory;
use PHPUnit\Framework\TestCase;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Slim\Factory\AppFactory;

final class Psr15Test extends TestCase
{
    use GateBehavior;

    protected function call(string $target, string $method, string $path, array $headers = [], string $body = ''): array
    {
        $factory = new Psr17Factory();
        $client = match ($target) {
            'live' => new Client(self::gateUrl(), skip: ['/healthz']),
            'open' => new Client(self::downUrl(), timeout: 1, logger: static fn () => null),
            'closed' => new Client(self::downUrl(), timeout: 1, failOpen: false, skip: ['/healthz'], logger: static fn () => null),
        };

        AppFactory::setResponseFactory($factory);
        $app = AppFactory::create();
        $app->add(new CapGateMiddleware($client, $factory, $factory));
        $app->any('/{path:.*}', static function (ServerRequestInterface $request, ResponseInterface $response) {
            $uri = $request->getUri();
            $target = $uri->getPath() . ($uri->getQuery() !== '' ? '?' . $uri->getQuery() : '');
            $response->getBody()->write("app {$request->getMethod()} $target");
            return $response;
        });

        $request = $factory->createServerRequest($method, "http://example.test$path", ['REMOTE_ADDR' => '203.0.113.7']);
        foreach ($headers as $name => $value) {
            $request = $request->withHeader($name, $value);
        }
        $request = $request->withHeader('Host', 'example.test')->withBody($factory->createStream($body));
        $response = $app->handle($request);

        return [$response->getStatusCode(), $response->getHeaders(), (string) $response->getBody()];
    }
}
