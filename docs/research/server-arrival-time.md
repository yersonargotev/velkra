# A true server arrival time on Turso Sync

Research date: 2026-12-15. Answers the acceptance criterion of [#23](https://github.com/yersonargotev/velkra/issues/23) "Whether a true server arrival time is attainable is recorded", and revisits the spec's assumption ([#16](https://github.com/yersonargotev/velkra/issues/16)) that, without a server hook, the Device records when a sync acknowledged each event.

## Answer

**Attainable, against `tursodb` 0.8.4's sync server; not yet confirmed on Turso Cloud.** A trigger on the Store's database stamps each Business Event with the server's clock at the push that delivered it, and every Device receives the stamp on its next pull. [packages/db/test/arrival.test.ts](../../packages/db/test/arrival.test.ts) proves it on every CI build.

## Why it works

Turso Sync has no server-side write hook, but its server applies a push as SQL statements against the Store's database. Triggers on that database fire there, at the server's clock:

```sql
CREATE TABLE event_arrivals (event_id TEXT PRIMARY KEY, arrived_at INTEGER NOT NULL);
CREATE TRIGGER stamp_arrival AFTER INSERT ON business_events
  WHEN NOT EXISTS (SELECT 1 FROM sqlite_schema WHERE name = 'turso_cdc')
  BEGIN
    INSERT OR IGNORE INTO event_arrivals
    VALUES (NEW.id, CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END;
```

- **The guard is required.** The schema, triggers included, reaches every Device on its next pull. Unguarded, the trigger fires on the Device when it records the event, stamps the Device's clock, and that row is what the push delivers. Only a Device's database holds Turso Sync's change log, `turso_cdc`, so the guard makes the trigger a no-op there. Removing it fails the test.
- **`INSERT OR IGNORE`** keeps the first arrival if a push is retried.
- **The trigger is created on the Store's database**, not in a Device migration: on Turso Cloud with `turso db shell`, locally through the sync server's `/v2/pipeline` endpoint, as the test does.

## Limits

- **Turso Cloud is unconfirmed.** The guard relies on Turso Sync internals of 0.8.4: that the server replays pushes as SQL with triggers enabled and has no `turso_cdc` table. Run the test's steps once against a scratch Turso Cloud database before building on it, and again on every Turso Sync upgrade.
- **A tampered Device can forge a stamp**, by pushing its own `event_arrivals` row before the event. This is the same accepted risk as any Device-written row (spec #16).
- **A restore is untested with the trigger.** `db:backup restore` writes the tables and their rows before it creates triggers, so restored stamps should survive unchanged. Test it before the Store relies on the stamps.
