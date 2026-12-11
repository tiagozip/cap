<?php

declare(strict_types=1);

namespace Cap\Gate\Laravel;

use Cap\Gate\Client;
use Cap\Gate\HttpFoundation;
use Closure;
use Symfony\Component\HttpFoundation\Request;

final class CapGateMiddleware
{
    public function __construct(private readonly Client $client)
    {
    }

    public function handle(Request $request, Closure $next): mixed
    {
        $response = $this->client->handle(HttpFoundation::request($request));
        return $response === null ? $next($request) : HttpFoundation::response($response);
    }
}
