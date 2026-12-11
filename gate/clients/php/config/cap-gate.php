<?php

return [
    'url' => env('CAP_GATE_URL', 'http://127.0.0.1:8923'),
    'prefix' => env('CAP_GATE_PREFIX', '/.cap/'),
    'timeout' => (float) env('CAP_GATE_TIMEOUT', 3),
    'fail_open' => (bool) env('CAP_GATE_FAIL_OPEN', true),
    'skip' => env('CAP_GATE_SKIP', ''),
    'trusted_proxies' => env('CAP_GATE_TRUSTED_PROXIES', ''),
];
