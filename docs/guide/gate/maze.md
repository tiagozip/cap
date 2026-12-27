---
description: "Cap Gate's optional maze sends crawlers that ignore your rules into an endless set of generated pages."
---

# Maze

Some crawlers ignore `robots.txt`, rotate their user agents and come back after a 403. The maze is an endless set of generated pages for those crawlers, each with plain-looking text and links to more pages. A crawler that walks in keeps fetching pages that are worth nothing to it.

The maze is off by default. Turn it on with:

```bash
CAP_MAZE=true
```

This turns the maze on, but nothing links to it until you turn on one of the entrances below.

## Entrances

The maze lives at a path made from your `CAP_GATE_SECRET`, like `/eccxoiq/`, or at `CAP_MAZE_PATH` if you set one. The entrances are:

| Setting | Entrance |
| --- | --- |
| `CAP_MAZE_INJECT=true` | Adds a hidden link to the maze at the end of each HTML page the gate proxies. People never see it, and the link has `rel="nofollow"`, so well-behaved crawlers skip it. |
| `CAP_MAZE_DENIED=true` | Sends clients that the policy denies into the maze instead of showing them a 403. |

When `SERVE_ROBOTS_TXT` is on, the gate's `robots.txt` also disallows the maze path. Only a crawler that ignores both `nofollow` and `robots.txt` reaches the maze through the injected link.

`CAP_MAZE_INJECT` only works in the standalone setup, where the gate sees your pages. The gate asks your app for uncompressed HTML and sends each page once it has all of it, so pages your app streams arrive in one piece. With middleware or the Worker, set `CAP_MAZE_PATH` and add the link to your own layout instead:

```html
<a href="/archive/index" rel="nofollow" hidden>archive</a>
```

Forward auth in nginx, Caddy and Traefik only asks the gate whether to allow or deny a request, so a denied client gets a 403 even when `CAP_MAZE_DENIED` is on, and trapped clients aren't sent to maze pages.

## Maze pages

A client that opens a maze page is trapped for 24 hours. The gate identifies it by its user agent together with its address, grouping IPv6 addresses by /64. While it's trapped, every `GET` it makes anywhere on the site returns a maze page, paths your policy allows included, and its form posts get a 403. A monitor or script of your own that follows the hidden link is trapped too, so give it an [`ALLOW` rule](./policies.md#custom-policies) for its address.

The gate tells browsers apart by the `Sec-Fetch-Mode` header and never traps a client that sends it, so a maze link hidden in an image or iframe on another site can't lock real visitors out. Browsers leave the header out on plain `http://` sites, so serve the site over HTTPS before you turn the maze on. The gate also never holds a visitor who has passed the verification page. A client that your policy allows by a named rule, like a verified Googlebot or Discordbot, isn't trapped either and gets a 404 from the maze.

Every maze page carries `noindex, nofollow` in a meta tag and in the `X-Robots-Tag` header, which keeps them out of search results.

## Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `CAP_MAZE` | `false` | Turns the maze on. |
| `CAP_MAZE_INJECT` | `false` | Adds a hidden link to proxied HTML. |
| `CAP_MAZE_DENIED` | `false` | Sends denied clients into the maze. |
| `CAP_MAZE_TRAP_FOR` | `24h` | How long a client stays trapped. `0` turns trapping off. |
| `CAP_MAZE_DELAY` | `0` | Milliseconds between the 8 pieces of each page. |
| `CAP_MAZE_PATH` | made from the secret | Path of the maze. |

`CAP_MAZE_DELAY` holds the crawler's connection open longer, but it holds a connection open on your server too, so start with a small value. Trapped clients are kept in memory. Each instance has its own list, and a restart clears it.
