/**
 * Backs up the Store's Turso database through Turso Sync, the way a Device
 * downloads it, and checks a backup's Business Events:
 *
 *   bun scripts/backup.ts pull <sync-url> <file>      back the database up into a new file
 *   bun scripts/backup.ts check <file>                a backup's integrity and Business Events
 *   bun scripts/backup.ts restore <sync-url> <file>   restore a backup into a new, empty database
 *   bun scripts/backup.ts compare <sync-url> <file>   does the database hold exactly the backup's Business Events?
 *
 * SYNC_AUTH_TOKEN authenticates with Turso Cloud; a local sync server needs none.
 * The restore procedure is in README.md#backup-and-restore.
 */
import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { connect } from "@tursodatabase/sync";
import { z } from "zod";

/** A Turso database Devices sync with. */
export type SyncSource = { url: string; authToken?: string };

/** What a backup holds: SQLite's integrity check, its tables, and its Business Events. */
export type BackupSummary = {
  integrity: string;
  /** The app's tables, such as `business_events` and the migrations Devices check. */
  tables: string[];
  events: number;
  byType: Record<string, number>;
  /** The earliest and latest Device time among its Business Events. */
  firstRecordedAt: Date | null;
  lastRecordedAt: Date | null;
  /** SHA-256 over every Business Event, so two databases holding the same ones match. */
  digest: string;
};

/** Tables the sync client keeps for itself; the server's database has none of them. */
const CLIENT_ONLY_TABLE = /^(turso_cdc|__turso_internal_)/;

/** Tables the sync engine keeps for itself, on the server or the client. */
const ENGINE_TABLE = /^(sqlite_|turso_|__turso_internal_)/;

/**
 * Downloads the whole database at `source` into `file`, a new standalone
 * SQLite file that any SQLite tool opens.
 */
export async function backUp(source: SyncSource, file: string) {
  if (existsSync(file)) throw new Error(`${file} already exists.`);
  const work = mkdtempSync(join(tmpdir(), "velkra-backup-"));
  try {
    const replica = join(work, "store.db");
    const client = await connect({
      path: replica,
      url: source.url,
      authToken: source.authToken,
      clientName: "velkra-backup",
    });
    await client.pull();
    await client.checkpoint();
    await client.close();
    // Checkpointed, the main file holds the whole database. Turso keeps it
    // locked, so the copy is what gets cleaned up.
    copyFileSync(replica, file);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  {
    using backup = new Database(file);
    const clientTables = backup
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_schema WHERE type = 'table'",
      )
      .all()
      .filter(({ name }) => CLIENT_ONLY_TABLE.test(name));
    for (const { name } of clientTables)
      backup.run(`DROP TABLE ${quote(name)}`);
    if (clientTables.length > 0)
      backup.run("DELETE FROM sqlite_sequence WHERE name LIKE 'turso_cdc%'");
    backup.run("VACUUM");
    // One self-contained file, with no -wal or -shm beside it.
    backup.run("PRAGMA journal_mode = DELETE");
  }
  // Leaving WAL mode leaves its shared-memory file behind.
  rmSync(`${file}-shm`, { force: true });
  return summarize(file);
}

/**
 * Writes a backup's tables, schema and rows, into the empty database at
 * `target` through Turso Sync, the way a Device writes, so every Device that
 * enrolls against it downloads the backup. A file served as it is would not
 * be: a sync server streams what it wrote, not a file it was handed.
 */
export async function restore(target: SyncSource, backupFile: string) {
  const work = mkdtempSync(join(tmpdir(), "velkra-restore-"));
  try {
    using backup = new Database(backupFile, { readonly: true });
    const schema = backup
      .query<{ type: string; name: string; tbl_name: string; sql: string }, []>(
        "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type = 'table' DESC, rowid",
      )
      .all()
      .filter((entry) => !ENGINE_TABLE.test(entry.tbl_name));

    const client = await connect({
      path: join(work, "restore.db"),
      url: target.url,
      authToken: target.authToken,
      clientName: "velkra-restore",
    });
    try {
      await client.pull();
      const existing = z
        .array(z.object({ name: z.string() }))
        .parse(
          await (
            await client.prepare(
              "SELECT name FROM sqlite_schema WHERE type = 'table'",
            )
          ).all(),
        );
      const occupied = existing.filter(({ name }) => !ENGINE_TABLE.test(name));
      if (occupied.length > 0)
        throw new Error(
          `${target.url} is not empty: it has ${occupied.map(({ name }) => name).join(", ")}. Restore into a new database.`,
        );

      await client.exec("BEGIN");
      for (const entry of schema) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- schema in order
        await client.exec(entry.sql);
        if (entry.type !== "table") continue;
        const rows = backup
          .query<Record<string, unknown>, []>(
            `SELECT * FROM ${quote(entry.name)}`,
          )
          .all();
        const [first] = rows;
        if (!first) continue;
        const columns = Object.keys(first);
        // oxlint-disable-next-line eslint/no-await-in-loop -- one statement per table
        const insert = await client.prepare(
          `INSERT INTO ${quote(entry.name)} (${columns.map(quote).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        );
        for (const row of rows)
          // oxlint-disable-next-line eslint/no-await-in-loop -- rows in order
          await insert.run(...columns.map((column) => row[column]));
      }
      await client.exec("COMMIT");
      await client.push();
    } finally {
      await client.close();
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

type EventRow = { type: string; device_time: number };

/** Checks a backup file and sums up its Business Events. */
export function summarize(file: string): BackupSummary {
  using db = new Database(file, { readonly: true });
  const integrity = db
    .query<{ integrity_check: string }, []>("PRAGMA integrity_check")
    .all()
    .map((row) => row.integrity_check)
    .join("; ");
  const tables = db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name",
    )
    .all()
    .map(({ name }) => name)
    .filter((name) => !ENGINE_TABLE.test(name));
  // An empty Store: no Device has created the schema yet.
  const rows = tables.includes("business_events")
    ? db
        .query<EventRow & Record<string, unknown>, []>(
          "SELECT * FROM business_events ORDER BY id",
        )
        .all()
    : [];

  const byType: Record<string, number> = {};
  const hash = new Bun.CryptoHasher("sha256");
  for (const row of rows) {
    byType[row.type] = (byType[row.type] ?? 0) + 1;
    hash.update(JSON.stringify(Object.values(row)) + "\n");
  }
  const times = rows.map((row) => row.device_time);
  return {
    integrity,
    tables,
    events: rows.length,
    byType,
    firstRecordedAt: times.length > 0 ? new Date(Math.min(...times)) : null,
    lastRecordedAt: times.length > 0 ? new Date(Math.max(...times)) : null,
    digest: hash.digest("hex"),
  };
}

/** Downloads the database at `source` and compares its tables and Business Events with the backup's. */
export async function compare(source: SyncSource, backupFile: string) {
  const work = mkdtempSync(join(tmpdir(), "velkra-compare-"));
  try {
    const database = await backUp(source, join(work, "database.db"));
    const backup = summarize(backupFile);
    return {
      matches:
        database.integrity === "ok" &&
        backup.integrity === "ok" &&
        database.tables.join() === backup.tables.join() &&
        database.digest === backup.digest,
      backup,
      database,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function formatSummary(label: string, summary: BackupSummary) {
  const types = Object.entries(summary.byType)
    .map(([type, count]) => `  ${type}: ${count}`)
    .join("\n");
  return [
    label,
    `integrity: ${summary.integrity}`,
    `tables: ${summary.tables.join(", ") || "-"}`,
    `Business Events: ${summary.events}`,
    ...(types ? [types] : []),
    `recorded: ${summary.firstRecordedAt?.toISOString() ?? "-"} to ${summary.lastRecordedAt?.toISOString() ?? "-"}`,
    `digest: ${summary.digest}`,
  ].join("\n");
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  const authToken = process.env.SYNC_AUTH_TOKEN || undefined;
  if (command === "pull" && args.length === 2) {
    const [url = "", file = ""] = args;
    const summary = await backUp({ url, authToken }, file);
    console.log(formatSummary(file, summary));
    process.exit(summary.integrity === "ok" ? 0 : 1);
  } else if (command === "check" && args.length === 1) {
    const summary = summarize(args[0] ?? "");
    console.log(formatSummary(args[0] ?? "", summary));
    process.exit(summary.integrity === "ok" ? 0 : 1);
  } else if (command === "restore" && args.length === 2) {
    const [url = "", file = ""] = args;
    await restore({ url, authToken }, file);
    console.log(
      `Restored ${file} into ${url}. Compare them before any Device enrolls against it.`,
    );
  } else if (command === "compare" && args.length === 2) {
    const [url = "", file = ""] = args;
    const result = await compare({ url, authToken }, file);
    console.log(formatSummary(`backup ${file}`, result.backup));
    console.log(formatSummary(`\ndatabase ${url}`, result.database));
    console.log(
      result.matches
        ? "\nThe database holds exactly the backup's tables and Business Events."
        : "\nThe database does not match the backup.",
    );
    process.exit(result.matches ? 0 : 1);
  } else {
    console.error(
      "Usage: backup.ts pull <sync-url> <file> | check <file> | restore <sync-url> <file> | compare <sync-url> <file>",
    );
    process.exit(2);
  }
}
