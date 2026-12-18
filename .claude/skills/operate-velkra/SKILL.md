---
name: operate-velkra
description: Operate Velkra's platform on Cloudflare and Turso, staging or production. Use to deploy, rotate a Worker secret, issue a Bootstrap Code, or check backups and rehearse a restore.
---

# Operate Velkra

The platform is two targets, each a web Worker, an API Worker, a Store database, an access database, and a KV namespace; [README.md#deployment](../../../README.md#deployment) names every one. **Production** is the Store: its Business Events are the shop's books, and nothing recorded there can be deleted. **Staging** is a rehearsal Store holding sample data. The Store's back-office (Products, Sales, Expenses) belongs to the `velkra` CLI's own skill (`velkra skill`); this one covers the platform under it.

Run `cf`, `turso`, and `gh` directly; they are on the PATH. `cf auth whoami` and `turso auth whoami` show the signed-in accounts; when one is missing, ask the user to run `! cf auth login` or `! turso auth login`.

## Name the target first

Before any action that changes a Worker, a database, a secret, or a KV namespace, the user names the target, staging or production, in this conversation. A request that names neither gets that question before anything runs. The target's names come from the README's table, and every command below runs against that target's names only. Reads need no choice: listing secret names, `curl` on an API, `gh run list`, `db:backup check` on a local file.

Rehearse on staging, then repeat the same commands on production with production's names.

## Production guardrails

Production's databases change only through Devices, agents, and the API. An operator only reads them:

- `velkra-store` is read with a read-only token (`turso db tokens create velkra-store -r`) and `db:backup pull`. `db:seed-catalog`, `db:push`, `db:migrate`, `db:backup restore`, `turso db shell`, `turso db destroy`, and `turso db tokens invalidate` never touch `velkra-store` or `velkra-access`, nor `cf` deletes production's Workers or KV namespace.
- A restore goes into a new database, never over the Store's ([README.md#backup-and-restore](../../../README.md#backup-and-restore)). Pointing production's API at a restored database is a real recovery: it cuts off every enrolled phone, so it runs only on the user's explicit word for that step.
- Production deploys come from an up-to-date `main` with a clean tree, after the same change deployed to staging.

## Prove the API

After every deploy or secret change, both must hold:

```sh
curl -s https://<api>.yersonargotev.workers.dev/              # OK
curl -s -X POST https://<api>.yersonargotev.workers.dev/devices \
  -H 'content-type: application/json' -d '{"code":"bogus"}'    # {"error":"CodeNotRedeemable"}, HTTP 400
```

The second reaches the access database, so a 500 there means an access secret is wrong. A change a User can see then goes through the `verify-velkra` skill.

## Deploy

`bun run deploy:staging` or `bun run deploy` from the repository root deploys the API, then the web app built against it. Prove the API.

## Rotate a secret

The secrets and their sources are in the README's Deployment section, declared in [apps/server/cloudflare.config.ts](../../../apps/server/cloudflare.config.ts). `cf workers secrets list --worker <api>` lists their names. Change one at a time; each update deploys a new version at once:

```sh
value=$(turso db tokens create <access-db>)   # the new value, minted into a variable
cf workers secrets update <NAME> --worker <api> --type secret_text --text "$value"
```

Keep the value inside the variable: out of logs, replies, files, and commits. Prove the API after each one. `cf deploy --secrets-file` is for a Worker's first deploy only.

A database token stays valid after its replacement. To retire a leaked one, `turso db tokens invalidate <db> --yes` kills every token of that database, the API's included, so mint and set the new token right after and prove the API; on production this is a short outage the user agrees to first.

## Issue a Bootstrap Code

The README's command, with the target's access database (`velkra-access` or `velkra-staging-access`), prints a single-use code valid for a day; its prefix is one to three letters no Device has used, and `already belongs to a Device` means pick another. The code enrolls a Device as the Store's first, so hand it to the user alone. A Store that already has Devices needs one only after losing every Device or in a restore's step 6; otherwise an Administrator issues enrollment codes from the phone's **Teléfonos**.

## Check backups

1. `gh run list -w backup.yml -L 5`: one successful run a day. A failure, or a day without a run, is the finding; a schedule GitHub paused after 60 days without commits comes back with `gh workflow enable backup.yml`.
2. Back up the target now and check it, into the session's scratch directory, outside the repository:
   ```sh
   SYNC_AUTH_TOKEN=$(turso db tokens create <store-db> -r -e 1d) \
     bun run db:backup pull $(turso db show <store-db> --url) <scratch>/store.db
   bun run db:backup check <scratch>/store.db   # integrity: ok, tables, Business Events by type
   ```
   A production backup holds Customers' personal data: delete the file when done.
3. The daily backups open only with the developer's age key, which the user keeps; decrypting one (the README's `age -d`) is the user's step.

## Rehearse a restore

Run the README's restore steps 1, 4, and 5 with a backup from Check backups, into a throwaway `velkra-restored-drill-<date>`. `compare` must print `holds exactly the backup's tables and Business Events`. Then `turso db destroy velkra-restored-drill-<date> --yes`. Steps 2, 3, and 6 are a real recovery: production only, on the user's word.
