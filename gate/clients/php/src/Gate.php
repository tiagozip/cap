<?php

declare(strict_types=1);

namespace Cap\Gate;

final class Gate
{
    public static function protect(array|Client $options = []): void
    {
        $client = $options instanceof Client ? $options : Client::fromEnv($options);
        $response = $client->handle(Request::fromGlobals());
        if ($response === null) {
            return;
        }
        $response->send();
        exit;
    }
}
