<?php

declare(strict_types=1);

namespace Cap\Gate\Tests;

use Cap\Gate\Client;
use Cap\Gate\Laravel\CapGateMiddleware;
use Cap\Gate\Laravel\CapGateServiceProvider;
use Cap\Gate\Symfony\CapGateSubscriber;
use Illuminate\Container\Container;
use Illuminate\Config\Repository;
use Illuminate\Http\Request as LaravelRequest;
use PHPUnit\Framework\TestCase;
use Symfony\Component\EventDispatcher\EventDispatcher;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Event\RequestEvent;
use Symfony\Component\HttpKernel\HttpKernelInterface;
use Symfony\Component\HttpKernel\KernelEvents;

final class FrameworkTest extends TestCase
{
    use GateBehavior;

    private bool $symfony = false;

    private function client(string $target): Client
    {
        return match ($target) {
            'live' => new Client(self::gateUrl(), skip: ['/healthz']),
            'open' => new Client(self::downUrl(), timeout: 1, logger: static fn () => null),
            'closed' => new Client(self::downUrl(), timeout: 1, failOpen: false, skip: ['/healthz'], logger: static fn () => null),
        };
    }

    private static function server(array $headers): array
    {
        $server = ['REMOTE_ADDR' => '203.0.113.7', 'HTTP_HOST' => 'example.test'];
        foreach ($headers as $name => $value) {
            $key = strtoupper(str_replace('-', '_', $name));
            $server[in_array($key, ['CONTENT_TYPE', 'CONTENT_LENGTH'], true) ? $key : "HTTP_$key"] = $value;
        }
        return $server;
    }

    protected function call(string $target, string $method, string $path, array $headers = [], string $body = ''): array
    {
        $app = static fn ($request) => new Response("app {$request->getMethod()} {$request->getRequestUri()}");

        if ($this->symfony) {
            $request = Request::create("http://example.test$path", $method, [], [], [], self::server($headers), $body);
            $dispatcher = new EventDispatcher();
            $dispatcher->addSubscriber(new CapGateSubscriber($this->client($target)));
            $event = new RequestEvent($this->createMock(HttpKernelInterface::class), $request, HttpKernelInterface::MAIN_REQUEST);
            $dispatcher->dispatch($event, KernelEvents::REQUEST);
            $response = $event->getResponse() ?? $app($request);
        } else {
            $request = LaravelRequest::create("http://example.test$path", $method, [], [], [], self::server($headers), $body);
            $response = (new CapGateMiddleware($this->client($target)))->handle($request, $app);
        }

        return [$response->getStatusCode(), $response->headers->all(), (string) $response->getContent()];
    }

    public function testSymfonySubscriber(): void
    {
        $this->symfony = true;
        $this->testCurlReachesApp();
        $this->testBrowserGetsChallenge();
        $this->testGptBotDenied();
        $this->testAssetPassthrough();
        $this->testPostPassthrough();
        $this->testFailOpen();
        $this->testFailClosed();
        $this->assertSame([KernelEvents::REQUEST => ['onKernelRequest', 256]], CapGateSubscriber::getSubscribedEvents());
    }

    public function testLaravelServiceProvider(): void
    {
        putenv('CAP_GATE_URL=http://gate.internal:9000');
        $container = new class extends Container {
            public function configurationIsCached() { return false; }

            public function configPath($path = "")
            {
                return "/config/$path";
            }
        };
        $container->instance('config', new Repository());
        Container::setInstance($container);
        $provider = new CapGateServiceProvider($container);
        $provider->register();
        $client = $container->make(Client::class);
        $this->assertSame('http://gate.internal:9000', $client->gateUrl);
        $this->assertSame('/.cap/', $client->prefix);
        $this->assertTrue($client->failOpen);
        $this->assertSame($client, $container->make(Client::class));
        putenv('CAP_GATE_URL');
    }
}
