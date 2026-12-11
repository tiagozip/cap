<?php

declare(strict_types=1);

namespace Cap\Gate;

use Symfony\Component\HttpFoundation\Request as SymfonyRequest;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;

final class HttpFoundation
{
    public static function request(SymfonyRequest $request): Request
    {
        $method = $request->getMethod();

        return new Request(
            $method,
            $request->getRequestUri(),
            $request->headers->all(),
            in_array($method, ['GET', 'HEAD'], true) ? '' : (string) $request->getContent(),
            (string) $request->getClientIp(),
            $request->getScheme(),
            $request->getHttpHost(),
        );
    }

    public static function response(Response $response): SymfonyResponse
    {
        $out = new SymfonyResponse($response->body, $response->status);
        $out->headers->remove('Cache-Control');
        foreach ($response->headers as [$name, $value]) {
            $out->headers->set($name, $value, false);
        }
        return $out;
    }
}
