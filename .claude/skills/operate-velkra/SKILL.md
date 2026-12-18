---
name: operate-velkra
description: Operate Velkra's platform on Cloudflare and Turso. Use to deploy, rotate a Worker secret, issue a Bootstrap Code, or check backups and rehearse a restore.
---

# Operate Velkra

The platform is two targets, each a web Worker, an API Worker, a Store database, an access database, and a KV namespace; [README.md#deployment](../../../README.md#deployment) names every one. **Production** is the Store: its Business Events are the shop's books, and nothing recorded there can be deleted. **Staging** is a rehearsal Store holding sample data. The Store's back-office (Products, Sales, Expenses) belongs to the `velkra` CLI's own skill (`velkra skill`); this one covers the platform under it.

Run `cf`, `turso`, and `gh` directly. `cf auth whoami` and `turso auth whoami` show the signed-in accounts; when one is missing, ask the user to run `! cf auth login` or `! turso auth login`.

## Name the target first

Before any command that touches a target's Workers, secrets, databases, or KV namespace, the user names the target, staging or production, in this conversation. A request that names neither gets that question before anything runs. Every command then uses that target's names from the README's table. Only these reads need no choice: listing secret names, `curl` on an API, and `gh run list`.

Rehearse on staging, then repeat the same commands on production with production's names.

## Production guardrails

- `velkra-store` takes writes only from Devices and agents. The operating developer reaches it with a read-only token (`turso db tokens create velkra-store -r`) for `db:backup pull`.
- `velkra-access` changes only through the API and `bootstrap-code`.
- Commands that write, reset, or delete a database (`db:seed-catalog`, `db:push`, `db:migrate`, `db:backup restore`, `turso db shell`, `turso db destroy`) run against staging's databases or a restore's new one.
- Production's Workers and KV namespace are deployed and updated, never deleted.
- Production deploys come from an up-to-date `main` with a clean tree, after the same change deployed to staging.
- Two actions interrupt the Store and run on production only on the user's explicit word for that action: `turso db tokens invalidate` on its databases, and pointing its API at a restored database (the README's restore step 2, which cuts off every enrolled phone).

## Prove the API

After every deploy or secret change, both must hold:

```sh
curl -s https://<api>.yersonargotev.workers.dev/              # OK
curl -s -X POST https://<api>.yersonargotev.workers.dev/devices \
  -H 'content-type: application/json' -d '{"code":"bogus"}'    # {"error":"CodeNotRedeemable"}, HTTP 400
```

The second reaches the access database, so a 500 there means an access secret is wrong. A change a User can see then goes through the `verify-velkra` skill.

## Deploy

`bun run deploy:staging` or `bun run deploy`, from the repository root. Prove the API.

## Prepare a Store

A Store's database needs, once, the arrival stamp and the redaction log the API follows; without the log, every agent call reads the whole event log. `turso db shell <store-db> "select name from sqlite_schema where name in ('stamp_arrival', 'log_redaction')"` lists what it has. When one is missing, after the first Device has synced:

```sh
SYNC_AUTH_TOKEN=$(turso db tokens create <store-db> -e 1d) bun run db:prepare-store $(turso db show <store-db> --url)
```

It only creates what is missing. On production it runs on the user's explicit word.

## Rotate a secret

`cf workers secrets list --worker <api>` lists the names; the README's Deployment section gives each one's source. Change one at a time, minting the new value into a shell variable so it stays out of logs, replies, files, and commits:

```sh
cf workers secrets update <NAME> --worker <api> --type secret_text --text "$value"
```

Each update deploys a new version at once; prove the API after each. `cf deploy --secrets-file` is for a Worker's first deploy only.

A database token stays valid after its replacement. To retire a leaked one, `turso db tokens invalidate <db> --yes` kills every token of that database, the API's included, so mint and set the new token right after and prove the API.

## Issue a Bootstrap Code

The README's `bootstrap-code` command, with the target's access database, prints a single-use code valid for a day. Its prefix is one to three letters no Device has used; `already belongs to a Device` means pick another. The code enrolls the Store's first Device, so hand it to the user alone. A Store that already has Devices needs one only after losing every Device or in a restore's step 6; otherwise an Administrator issues an Enrollment Code from the phone's **Teléfonos**.

## Check backups

1. `gh run list -w backup.yml -L 5`: one successful run a day. A failure, or a day without a run, is the finding; a paused schedule comes back with `gh workflow enable backup.yml`.
2. Back up the target now and check it, into a file in the session's scratch directory:
   ```sh
   SYNC_AUTH_TOKEN=$(turso db tokens create <store-db> -r -e 1d) \
     bun run db:backup pull $(turso db show <store-db> --url) <scratch-dir>/store.db
   bun run db:backup check <scratch-dir>/store.db   # integrity: ok, tables, Business Events by type
   ```
   A production backup holds Customers' personal data: delete the file when done.
3. The daily backups open only with the developer's age key, which the user keeps; decrypting one is the user's step.

## Rehearse a restore

Run the README's restore steps 1, 4, and 5 with the backup from Check backups, into a throwaway `velkra-restored-drill-<date>`; step 5's `compare` must pass. Then `turso db destroy velkra-restored-drill-<date> --yes`. Steps 2 and 6 belong to a real recovery.
