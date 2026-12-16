import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { Client } from "@libsql/client";
import { z } from "zod";

import { parseReceiptPrefix } from "@velkra/core/access";
import type { Clock } from "@velkra/core/events";

/** A bootstrap code waits a day for the developer to hand it over. */
const BOOTSTRAP_CODE_MINUTES = 24 * 60;
/** An enrollment code is typed on the new Device right away. */
const ENROLLMENT_CODE_MINUTES = 10;

/** Easy to read aloud and type: no 0/O or 1/I/L. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export type IssuedCode = { code: string; expiresAt: Date };

export type EnrolledDevice = {
  deviceId: string;
  /** The Device's credential for the API. Only its hash is kept. */
  deviceSecret: string;
  receiptPrefix: string;
};

/** A Device as the Administrator sees it in the Store's list. */
export type ListedDevice = {
  deviceId: string;
  receiptPrefix: string;
  enrolledAt: Date;
  /** When an Administrator revoked it, or null while it may sync. */
  revokedAt: Date | null;
};

export type RevokeResult =
  | { ok: true; revokedAt: Date }
  | {
      ok: false;
      error: { kind: "DeviceNotFound" } | { kind: "RevokingThisDevice" };
    };

export type IssueCodeResult =
  | { ok: true; issued: IssuedCode }
  | {
      ok: false;
      error: { kind: "ReceiptPrefixInvalid" } | { kind: "ReceiptPrefixTaken" };
    };

export type RedeemResult =
  | { ok: true; device: EnrolledDevice }
  | {
      ok: false;
      error: { kind: "CodeNotRedeemable" } | { kind: "ReceiptPrefixTaken" };
    };

const deviceRow = z.object({
  id: z.string(),
  receipt_prefix: z.string(),
  enrolled_at: z.number(),
  revoked_at: z.number().nullable(),
});

function hash(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

/** Codes are compared in capitals without spaces or dashes, as people type them. */
function normalizeCode(code: string) {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function newCode() {
  const letters = Array.from(
    randomBytes(8),
    (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length],
  ).join("");
  return `${letters.slice(0, 4)}-${letters.slice(4)}`;
}

/**
 * Enrolled Devices and the one-time codes that enroll them, kept in the
 * server's access database. That database never syncs to Devices: it holds
 * credential hashes.
 */
export function createDeviceRegistry(db: Client, clock: Clock) {
  async function prefixTaken(prefix: string) {
    const now = clock.now().getTime();
    const { rows } = await db.execute({
      sql: `select 1 from devices where receipt_prefix = ?1
            union all
            select 1 from enrollment_codes
            where receipt_prefix = ?1 and redeemed_by is null and expires_at > ?2`,
      args: [prefix, now],
    });
    return rows.length > 0;
  }

  async function issue(
    receiptPrefix: string,
    issuedBy: string | null,
    minutes: number,
  ): Promise<IssueCodeResult> {
    const parsed = parseReceiptPrefix(receiptPrefix);
    if (!parsed.ok) return parsed;
    const { prefix } = parsed;
    if (await prefixTaken(prefix))
      return { ok: false, error: { kind: "ReceiptPrefixTaken" } };
    const code = newCode();
    const expiresAt = new Date(clock.now().getTime() + minutes * 60_000);
    await db.execute({
      sql: "insert into enrollment_codes (code_hash, receipt_prefix, issued_by, expires_at) values (?, ?, ?, ?)",
      args: [hash(normalizeCode(code)), prefix, issuedBy, expiresAt.getTime()],
    });
    return { ok: true, issued: { code, expiresAt } };
  }

  return {
    /** Creates the access tables when the database is new. */
    async prepare() {
      await db.batch(
        [
          `create table if not exists devices (
            id text primary key,
            secret_hash text not null unique,
            receipt_prefix text not null unique,
            enrolled_at integer not null,
            revoked_at integer
          )`,
          `create table if not exists enrollment_codes (
            code_hash text primary key,
            receipt_prefix text not null,
            issued_by text references devices (id),
            expires_at integer not null,
            redeemed_by text references devices (id)
          )`,
        ],
        "write",
      );
      // Access databases created before revocation lack its column.
      const { rows } = await db.execute("pragma table_info(devices)");
      if (!rows.some((column) => column["name"] === "revoked_at"))
        await db.execute("alter table devices add column revoked_at integer");
    },

    /** A single-use code for the first Device, issued by the developer on the server. */
    issueBootstrapCode(prefix: string) {
      return issue(prefix, null, BOOTSTRAP_CODE_MINUTES);
    },

    /** A single-use code, valid for 10 minutes, that an enrolled Device issues for another. */
    issueEnrollmentCode(issuedBy: string, prefix: string) {
      return issue(prefix, issuedBy, ENROLLMENT_CODE_MINUTES);
    },

    /** Enrolls a new Device with an unexpired, unused code. */
    async redeem(code: string): Promise<RedeemResult> {
      const deviceId = randomUUID();
      const deviceSecret = randomBytes(32).toString("base64url");
      const now = clock.now().getTime();
      try {
        // One write transaction: the Device is enrolled and the code used, or neither.
        const [enrolled] = await db.batch(
          [
            {
              sql: `insert into devices (id, secret_hash, receipt_prefix, enrolled_at)
                    select ?, ?, receipt_prefix, ? from enrollment_codes
                    where code_hash = ? and redeemed_by is null and expires_at > ?
                      and (issued_by is null or issued_by not in
                        (select id from devices where revoked_at is not null))
                    returning receipt_prefix`,
              args: [
                deviceId,
                hash(deviceSecret),
                now,
                hash(normalizeCode(code)),
                now,
              ],
            },
            {
              sql: `update enrollment_codes set redeemed_by = ?1
                    where code_hash = ?2 and exists (select 1 from devices where id = ?1)`,
              args: [deviceId, hash(normalizeCode(code))],
            },
          ],
          "write",
        );
        const receiptPrefix = enrolled?.rows[0]?.["receipt_prefix"];
        if (typeof receiptPrefix !== "string")
          return { ok: false, error: { kind: "CodeNotRedeemable" } };
        return { ok: true, device: { deviceId, deviceSecret, receiptPrefix } };
      } catch (error) {
        if (
          String(error).includes(
            "UNIQUE constraint failed: devices.receipt_prefix",
          )
        )
          return { ok: false, error: { kind: "ReceiptPrefixTaken" } };
        throw error;
      }
    },

    /** The enrolled Device a credential belongs to, revoked or not, or null. */
    async authenticate(
      deviceSecret: string,
    ): Promise<{ deviceId: string; revoked: boolean } | null> {
      const { rows } = await db.execute({
        sql: "select id, revoked_at from devices where secret_hash = ?",
        args: [hash(deviceSecret)],
      });
      const id = rows[0]?.["id"];
      return typeof id === "string"
        ? { deviceId: id, revoked: rows[0]?.["revoked_at"] != null }
        : null;
    },

    /** Every Device ever enrolled, revoked ones included, by receipt prefix. */
    async list(): Promise<ListedDevice[]> {
      const { rows } = await db.execute(
        "select id, receipt_prefix, enrolled_at, revoked_at from devices order by receipt_prefix",
      );
      return rows.map((row) => {
        const device = deviceRow.parse(row);
        return {
          deviceId: device.id,
          receiptPrefix: device.receipt_prefix,
          enrolledAt: new Date(device.enrolled_at),
          revokedAt:
            device.revoked_at === null ? null : new Date(device.revoked_at),
        };
      });
    },

    /**
     * Revokes another Device: it gets no more tokens, and codes it issued stop
     * enrolling. Revoking it again keeps the first time.
     */
    async revoke(deviceId: string, by: string): Promise<RevokeResult> {
      if (deviceId === by)
        return { ok: false, error: { kind: "RevokingThisDevice" } };
      const { rows } = await db.execute({
        sql: `update devices set revoked_at = coalesce(revoked_at, ?)
              where id = ? returning revoked_at`,
        args: [clock.now().getTime(), deviceId],
      });
      const revokedAt = rows[0]?.["revoked_at"];
      if (revokedAt == null)
        return { ok: false, error: { kind: "DeviceNotFound" } };
      return { ok: true, revokedAt: new Date(Number(revokedAt)) };
    },
  };
}

export type DeviceRegistry = ReturnType<typeof createDeviceRegistry>;
