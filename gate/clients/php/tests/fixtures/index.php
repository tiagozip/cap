<?php

require __DIR__ . '/../../vendor/autoload.php';

Cap\Gate\Gate::protect([
    'fail_open' => getenv('CAP_GATE_FAIL_OPEN') !== 'false',
    'skip' => ['/healthz'],
]);

header('Content-Type: text/plain');
echo 'app ' . $_SERVER['REQUEST_METHOD'] . ' ' . $_SERVER['REQUEST_URI'];
