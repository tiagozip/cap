<?php

declare(strict_types=1);

namespace Cap\Gate\Symfony;

use Cap\Gate\Client;
use Cap\Gate\HttpFoundation;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpKernel\Event\RequestEvent;
use Symfony\Component\HttpKernel\KernelEvents;

final class CapGateSubscriber implements EventSubscriberInterface
{
    public function __construct(private readonly Client $client)
    {
    }

    public static function getSubscribedEvents(): array
    {
        return [KernelEvents::REQUEST => ['onKernelRequest', 256]];
    }

    public function onKernelRequest(RequestEvent $event): void
    {
        if (!$event->isMainRequest()) {
            return;
        }
        $response = $this->client->handle(HttpFoundation::request($event->getRequest()));
        if ($response !== null) {
            $event->setResponse(HttpFoundation::response($response));
        }
    }
}
