---
description: "Find risky users, linked accounts and login attacks in capd's Accounts pages, and work through the review queue."
---

# Accounts in the dashboard

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

Projects with [account protection](./accounts.md) have an **Accounts** menu in the sidebar. Its pages share one time range, the past 7 days by default. A user, device or IP counts as risky when its latest takeover or abuse score reaches the project's risky score, 70 by default.

| Page | What it shows |
| --- | --- |
| **Insights** | Credential stuffing logins, users who look taken over and suspicious signups, logins and signups against the previous period, site-wide attacks, top rules and signals, and the [**Account integration**](./accounts.md#let-a-coding-agent-do-it) card |
| **Data** | Tables of users, devices, IPs, networks, countries, browsers, operating systems, email domains and email endings, plus [clusters](#clusters). Pick the type at the start of the search bar, which takes filters such as `country:US`, `is:risky` or `browser:Chrome`. Users, devices and IPs export up to 5,000 rows as CSV |
| **Review** | The [queue](#review-queue) of risky users nobody has decided on yet |
| **Protection** | The protection mode, your account rules, the built-in checks and every [account setting](./account-settings.md) |

Clicking a user opens a profile with their scores and the events behind them, synced traits, devices, IPs, locations, trust and lists, and any [panels](./account-panels.md) from your own server. Device and IP profiles list the users seen on them.

## Review queue

**Review** goes through the users that need a decision, one at a time. It holds users whose takeover or abuse score reaches the risky score and that nobody has decided on yet.

| Key | Action |
| --- | --- |
| B | Block |
| C | Ask for a code |
| S | Mark safe, until you undo it or for a time from 1 hour to 30 days |
| U | Undo the last decision |

Users in the queue who share a device are grouped together. **Block** on a group blocks all of its users, and one undo brings them back. It leaves out accounts that look taken over, because a block would also lock out their real owners, but you can include them. The shared device itself isn't blocked.

### Review agent

The review agent asks a language model about the users waiting in the queue and shows what it suggests, with its reason, next to the decision buttons. Choose **Agent** on the Review page to set it up. A project has one agent, which all of its keys share.

1. Pick a provider. **Claude API** needs an API key from the [Claude Console](https://platform.claude.com). **Claude Code** and **Codex** use [the plan you already pay for](#use-your-claude-code-or-codex-login). **Other** takes the URL of any server with a chat completions API and support for JSON schemas, such as `https://models.example.com/v1`. For a model on your own network, turn on [private addresses](./webhooks.md#private-addresses) first.
2. Add instructions if your site has something the model should know, such as what spam usually looks like there.
3. Save it, then choose **Run now** or turn on **Run on a schedule** to run it every hour, every 6 hours or every day.

Users who are linked, because they share a device or network, have aliases of one mailbox or signed up in the same burst, go to the model together in one request of up to 20 users, so it can judge them as a group. Everyone else gets a request of their own. A run covers as many users as the limit you set, and your provider bills you for the requests or counts them towards your plan. A user is only sent again after they do something new, or after you change the model, the instructions or what gets sent. The page lists the last 50 runs. Opening one shows every user it asked about with the decision, the model's thinking, its answer and what capd sent, along with the time and tokens of each request. You can watch a run while it works or choose **Stop** to end it. The Claude API, Claude Code and Codex share a summary of the thinking, and other servers only show it if they return it. Logs are deleted after 30 days, or sooner if you erase the user. Erasing a user also deletes the thinking, answer and sent data of the request they were in, including for the other users in it.

The agent only suggests until you tick a decision under **Decide without asking you**. It then makes that decision by itself, with its reason as the note, and you can undo it like any other. The decisions stay until you undo them unless you pick a time under **Keep them**. Leave **Mark safe** off unless you have watched its suggestions for a while, since a safe user skips every account rule.

The model gets the user's scores, signals, matched rules, event results and times, networks, countries, cities, browsers and the domain of their email. For linked users, it also learns what they share through labels such as "device 1" and "ip 1", with the browser and system of a shared device and the network and country of a shared IP. It gets the scores, signup time, failed logins and decisions of up to 40 other users in the same group too. It never gets IP addresses, device IDs or user IDs. Usernames, full emails and the text of your [panels](./account-panels.md) are only sent if you tick them, so check that your privacy policy covers the provider before you do.

Usernames and panel text are written by the people being reviewed, who can try to talk the model into a decision. The model can't call tools or change anything itself, it can only answer with one of the three decisions or say it's unsure, and capd ignores any other answer.

To hear about finished runs, add the **Review agent finished** condition to a [webhook](./webhooks.md).

#### Use your Claude Code or Codex login

If you already use Claude Code or Codex, the agent can run through it instead of an API key. Pick it as the provider, choose **Connect a computer** and run the command it shows on a computer where `claude` or `codex` is signed in. The computer needs Node.js 20 or newer, and Windows needs WSL.

The command starts a small script that asks capd for users to review, passes each one to `claude` or `codex` and sends the answer back. It only makes requests to your server, so no ports have to be open. Your login never leaves that computer, and capd can't see it. The CLI runs in an empty folder with its tools turned off, and Codex also reads your global `AGENTS.md`.

Keep the script running for scheduled runs. If it's off when a run is due, the run starts once the script is back. The token in the command can only read and answer review jobs of this project, and **Disconnect** ends it.

## Email domains

**Domains** groups users by the domain of their email, or by endings such as `.com` and `.co.uk`, and shows how many of them signed up or were blocked. Clicking a row lists its users, and accounts without a synced email are left out.

## Clusters

A cluster is a group of accounts that share a device, an IP, aliases of one mailbox or a signup burst. You can block, challenge, list or export a cluster's accounts, devices and IPs together.

A cluster of 5 or more accounts with a score of 50 or more is marked as a likely ring, and its accounts get the `account_ring` signal.

## Event search

On the **Events** page, type `method:`, `factor:` or `action:` in the search bar to filter account events, such as `method:passkey`, `factor:totp`, `action:email_change` or `action:login:failed`.

When the project has more than one key, **This key** and **Project** at the top of the page choose whose events you see. An API key limited to some keys only gets the events of those keys.

A filter in the search bar matches an exact value. **Filter** at the end of the bar can also compare numbers, check lists and combine filters with "or", such as a takeover score above 70 or a login from a new country.

**View** switches the chart between time, the top values, a map and the hours of the week, splits the time chart by any field, picks the table's columns and exports the events. **Group by** turns the events into rows per user, IP address or another field, and you can select groups or single events to block them, ask them for a code or add them to a list. To come back to the same filters, grouping and columns later, save them under **View > Presets**. Every key keeps up to 30 presets.

To look into a spike, drag across it on the chart to list only the events from that time.

Opening a challenge or a solve shows its details, where **Check a rule** tells you whether one of your rules matches that event and which condition didn't.

## Agents and alerts

An AI agent connected to the [MCP server](./options.md#resources-and-prompts) can investigate for you. It proposes what to block or mark and waits for you before it changes anything. The server has a prompt for each of these jobs:

| Prompt | Job |
| --- | --- |
| `investigate_account` | One account |
| `find_attack` | A site-wide attack |
| `find_rings` | Clusters of linked accounts |
| `triage_review` | The review queue |

To hear about failed logins, code requests or attacks in Slack, Discord or your own endpoint, add a project webhook with one of the [account conditions](./webhooks.md#project-webhook-conditions).
