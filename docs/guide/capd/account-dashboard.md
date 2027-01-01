---
description: "Find risky users, linked accounts and login attacks in capd's Accounts pages, and work through the review queue."
---

# Accounts in the dashboard

::: warning Beta feature
Account protection is experimental and currently in beta.
:::

Projects with [account protection](./accounts.md) have an **Accounts** menu in the sidebar. Its pages share one time range, the past 7 days by default. A user, device or IP counts as risky when its latest takeover, abuse or bot score reaches the project's risky score, 70 by default.

| Page | What it shows |
| --- | --- |
| **Insights** | Credential stuffing logins, users who look taken over and suspicious signups, logins and signups against the previous period, site-wide attacks, top rules and signals, and the [**Account integration**](./accounts.md#let-a-coding-agent-do-it) card |
| **Data** | Tables of users, devices, IPs, networks, countries, browsers, operating systems, email domains and email endings, plus [clusters](#clusters). Pick the type at the start of the search bar, which takes filters such as `country:US`, `is:risky` or `browser:Chrome`. Users, devices and IPs export up to 5,000 rows as CSV |
| **Review** | The [queue](#review-queue) of risky users nobody has decided on yet |
| **Protection** | The protection mode, your account rules, the built-in checks and every [account setting](./account-settings.md) |

Clicking a user opens a profile with their scores and the events behind them, synced traits, devices, IPs, locations, trust and lists, and any [panels](./account-panels.md) from your own server. Device and IP profiles list the users seen on them.

The flag button bookmarks a user, device or IP so you can find it later. It puts them on a list called **Flagged**, which you can open under **Lists** or filter by on the **Data** page. Visitors aren't treated any differently unless you use the list in a [rule](./account-rules.md).

## Review queue

**Review** goes through the risky users that nobody has decided on yet, one at a time.

| Key | Action |
| --- | --- |
| B | Block |
| C | Ask for a code |
| S | Mark safe, until you undo it or for a time you pick |
| F | Flag the user, or remove the flag |
| U | Undo the last decision |

Users in the queue who share a device are grouped together. **Block** on a group blocks all of its users but not the device, and one undo brings them back. It leaves out accounts that look taken over, so their real owners aren't locked out, but you can include them.

### Review agent

The review agent asks a language model about the users in the queue and shows its suggestion and reason next to the decision buttons. Choose **Agent** on the Review page to set it up for all of the project's keys.

1. Pick a provider. **Claude API** needs an API key from the [Claude Console](https://platform.claude.com). **Claude Code** and **Codex** use [the plan you already pay for](#use-your-claude-code-or-codex-login). **Other** takes the URL of any server with a chat completions API and support for JSON schemas, such as `https://models.example.com/v1`. For a model on your own network, turn on [private addresses](./webhooks.md#private-addresses) first.
2. Add instructions if your site has something the model should know, such as what spam usually looks like there.
3. Save it, then choose **Run now** or turn on **Run on a schedule** to run it as often as you pick, up to every 30 days.

Users who share a device or network, have aliases of one mailbox or signed up in the same burst go to the model together, up to 20 per request, and everyone else gets a request of their own. Your provider bills you for the requests or counts them towards your plan, and you can limit how many users a run covers. A user is only sent again after they do something new, or after you change the model, the instructions or what gets sent.

The page lists the last 50 runs, and opening one shows the decision, thinking, answer and sent data for every user. Logs are deleted after 30 days. Erasing a user also deletes the log of the request they were in, including for the other users in it.

The agent only suggests until you tick a decision under **Decide without asking you**. It then makes that decision by itself, and you can undo it like any other. Leave **Mark safe** off until you trust its suggestions, since a safe user skips every account rule.

#### Data sent to the model

| Data | Sent |
| --- | --- |
| Scores, signals, matched rules, event results and times, networks, countries, cities, browsers and email domains | Always |
| For linked users, the browser and system of a shared device and the network and country of a shared IP, under labels such as "device 1" and "ip 1", and the scores, signup time, failed logins and decisions of up to 40 others in the group | Always |
| Usernames, full emails and the text of your [panels](./account-panels.md) | Only if you tick them |
| IP addresses, device IDs and user IDs | Never |

Usernames and panel text are written by the people being reviewed, who can use them to try to talk the model into a decision. The model can't call tools, and capd ignores any answer other than one of the three decisions or "unsure".

To hear about finished runs, add the **Review agent finished** condition to a [webhook](./webhooks.md).

#### Use your Claude Code or Codex login

If you already use Claude Code or Codex, the agent can run through it instead of an API key. Pick it as the provider, choose **Connect a computer** and run the command it shows on a computer where `claude` or `codex` is signed in. The computer needs Node.js 20 or newer, and Windows needs WSL.

The command starts a small script that asks capd for users to review, passes each one to `claude` or `codex` and sends the answer back. Your login never leaves that computer. The CLI runs in an empty folder with its tools turned off, and Codex also reads your global `AGENTS.md`.

Keep the script running for scheduled runs. If it's off when one is due, the run starts once the script is back. The token in the command can only read and answer review jobs of this project, and **Disconnect** ends it.

## Email domains

**Domains** groups users by the domain of their email, or by endings such as `.com` and `.co.uk`, and shows how many of them signed up or were blocked. Clicking a row lists its users, and accounts without a synced email are left out.

## Clusters

A cluster is a group of accounts that share a device, an IP, aliases of one mailbox or a signup burst. You can block, challenge, list or export a cluster's accounts, devices and IPs together.

A cluster of 5 or more accounts with a score of 50 or more is marked as a likely ring, and its accounts get the `account_ring` signal.

## Event search

On the **Events** page, type `method:`, `factor:` or `action:` in the search bar to filter account events, such as `method:passkey`, `factor:totp`, `action:email_change` or `action:login:failed`.

When the project has more than one key, **This key** and **Project** at the top of the page choose whose events you see. An API key limited to some keys only gets the events of those keys.

A filter in the search bar matches an exact value. **Filter** at the end of the bar can also compare numbers, check lists and combine filters with "or", such as a takeover score above 70 or a login from a new country.

**View** switches the chart between time, the top values, a map and the hours of the week, splits the time chart by any field, picks the table's columns and exports the events as CSV, NDJSON, SQLite or DuckDB. **Group by** turns the events into rows per user, IP address or another field, and you can select groups or single events to block them, ask them for a code or add them to a list. To come back to the same filters, grouping and columns later, save them under **View > Presets**. Every key keeps up to 30 presets.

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
