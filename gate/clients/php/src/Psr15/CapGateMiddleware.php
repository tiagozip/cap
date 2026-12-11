<?php

declare(strict_types=1);

namespace Cap\Gate\Psr15;

use Cap\Gate\Client;
use Cap\Gate\Request;
use Cap\Gate\Response;
use Psr\Http\Message\ResponseFactoryInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\StreamFactoryInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

final class CapGateMiddleware implements MiddlewareInterface
{
    public function __construct(
        private readonly Client $client,
        private readonly ResponseFactoryInterface $responses,
        private readonly StreamFactoryInterface $streams,
    ) {
    }

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $response = $this->client->handle(self::convert($request));
        return $response === null ? $handler->handle($request) : $this->toPsr($response);
    }

    public static function convert(ServerRequestInterface $request): Request
    {
        $uri = $request->getUri();
        $target = $uri->getPath() ?: '/';
        if ($uri->getQuery() !== '') {
            $target .= '?' . $uri->getQuery();
        }
        $server = $request->getServerParams();
        $host = $request->getHeaderLine('Host') ?: $uri->getHost() . ($uri->getPort() ? ':' . $uri->getPort() : '');
        $scheme = $uri->getScheme() ?: ((($server['HTTPS'] ?? 'off') !== 'off' && ($server['HTTPS'] ?? '') !== '') ? 'https' : 'http');
        $body = $request->getBody();
        if ($body->isSeekable()) {
            $body->rewind();
        }
        $content = (string) $body;
        if ($body->isSeekable()) {
            $body->rewind();
        }

        return new Request(
            $request->getMethod(),
            $target,
            $request->getHeaders(),
            $content,
            (string) ($server['REMOTE_ADDR'] ?? ''),
            $scheme,
            $host,
        );
    }

    private function toPsr(Response $response): ResponseInterface
    {
        $psr = $this->responses->createResponse($response->status);
        foreach ($response->headers as [$name, $value]) {
            $psr = $psr->withAddedHeader($name, $value);
        }
        return $psr->withBody($this->streams->createStream($response->body));
    }
}
