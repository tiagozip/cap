<?php

declare(strict_types=1);

namespace Cap\Gate\Laravel;

use Cap\Gate\Client;
use Illuminate\Support\ServiceProvider;

final class CapGateServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->mergeConfigFrom(__DIR__ . '/../../config/cap-gate.php', 'cap-gate');
        $this->app->singleton(Client::class, function ($app) {
            $config = $app['config']->get('cap-gate', []);
            return new Client(
                $config['url'] ?? null,
                $config['prefix'] ?? null,
                (float) ($config['timeout'] ?? 3.0),
                (bool) ($config['fail_open'] ?? true),
                Client::list($config['skip'] ?? []),
                trustedProxies: Client::list($config['trusted_proxies'] ?? []),
            );
        });
    }

    public function boot(): void
    {
        $this->publishes([__DIR__ . '/../../config/cap-gate.php' => $this->app->configPath('cap-gate.php')], 'cap-gate');
    }
}
