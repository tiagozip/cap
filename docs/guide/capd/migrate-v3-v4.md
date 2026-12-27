---
search: false
head:
  - - meta
    - name: robots
      content: noindex, follow
description: "How to upgrade a self-hosted Cap server from v3 to v4: what moves over on the first start, and the steps you do by hand."
---

# Migrating from v3 to v4

v4 renames the server from `standalone` to `capd` and moves analytics into DuckDB or ClickHouse. It also stores site key secrets, API keys and dashboard sessions in a new format. It doesn't accept the ones v3 made, so you reset each secret, replace your API keys and log in again once.

The Docker image stays the same, and so do your site keys and settings. Most of the move happens on its own when v4 first starts. The steps below are the ones you do yourself. Plan to do steps 3 to 5 in one go, because your sites' verification calls fail between the first start of v4 and each key's new secret.

## Upgrade steps

1. Back up Valkey. Site keys, secrets, settings and sessions all live there, and the snapshot is also your way back to v3:

   ```bash
   docker compose exec valkey valkey-cli SAVE
   docker compose cp valkey:/data/dump.rdb ./valkey-backup-v3.rdb
   ```

2. Keep your v3 compose file, and give Cap a data volume. Skip this step if your compose file already mounts `/usr/src/app/data`. Without a volume, the event database is lost every time the container is recreated. Add the volume to the `cap` service and declare it at the top level:

   ```yaml
   services:
     cap:
       volumes:
         - cap-data:/usr/src/app/data

   volumes:
     cap-data:
   ```

   ::: warning
   Don't swap in the v4 compose file here. It turns on Valkey's append-only file, and Valkey then ignores the snapshot v3 saved and starts empty. You can [move to it afterwards](#new-compose-file).
   :::

3. Switch the image to v4. Set the tag to `tiago2/cap:4`, either in the compose file or as `CAP_IMAGE` in `.env`, then pull and recreate:

   ```bash
   docker compose pull && docker compose up -d
   ```

   A compose file on `:3` stays on v3 until you change it. One on `:latest` gets v4 on its next pull.

4. Log in again with `ADMIN_KEY`. v4 signs out every v3 dashboard session.

5. Reset each site key's secret. Until you do, `/siteverify` returns 403 for that key. Open the key's **Key settings** page, click **Reset secret key** under **Danger zone**, and put the new secret in your backend. The key switcher marks each key that still needs this with **Secret outdated**.

6. Replace your API keys. v3 API keys return 401. Create new ones under **Instance settings > API and MCP** and delete the old ones.

Analytics now go to a DuckDB file inside the container. You can [use ClickHouse instead](./index.md#analytics-storage). To keep hourly counters in Valkey as v3 did, set `ANALYTICS=redis`. To [store no analytics](./index.md#analytics-storage), set `ANALYTICS=off`.

## Carried-over data

Site keys, settings and rate limits work unchanged. v4 keeps your hourly solve, fail and rate-limit counts from v3, so the chart over time keeps its history. capd doesn't import v3's totals by country, network and platform, and v3 never stored single requests, so the event list and those breakdowns start empty.

## Moving to the v4 compose file {#new-compose-file}

The v4 [compose file](./index.md#installation) writes every change to Valkey's append-only file, so a crash loses about a second of data at most instead of up to a minute. To switch, have the running Valkey write that file first:

```bash
docker compose exec valkey valkey-cli CONFIG SET appendonly yes
docker compose exec valkey valkey-cli INFO persistence
```

Once the second command shows `aof_rewrite_in_progress:0` and `aof_last_bgrewrite_status:ok`, put your `ADMIN_KEY` in `.env`, replace `docker-compose.yml` in the same folder and run `docker compose up -d`. The volumes have the same names, so your data stays.

## Rollback to v3

Set the image to `tiago2/cap:3`, put the snapshot from step 1 back and start the containers. This works with your v3 compose file, not with the v4 one:

```bash
docker compose stop
docker compose cp ./valkey-backup-v3.rdb valkey:/data/dump.rdb
docker compose up -d
```

v3 can't read a secret you already reset on v4, so reset those keys again on v3. Secrets you didn't touch keep working.
