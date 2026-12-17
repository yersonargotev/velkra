import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { AuthRequest } from "@cloudflare/workers-oauth-provider";
import type { Client } from "@libsql/client";
import { z } from "zod";

import type { Clock } from "@velkra/core/events";

import { codeFrom, hash, normalizeCode } from "../codes";

/** The authorization page's code waits a few minutes for the Administrator to type it. */
const APPROVAL_MINUTES = 5;
/** An Agent Connection acts for the Administrator until this long after she approves it. */
export const CONNECTION_HOURS = 12;
/** Logins are forgotten this long after their code expired, approved or not. */
const APPROVAL_KEPT_HOURS = 24;

/** An AI agent's link to the Store, through which it acts as the Administrator who approved it. */
export type AgentConnection = {
  id: string;
  /** The name the agent's client registered with, such as "Claude Code". */
  clientName: string;
  /** The Administrator it acts as. */
  userId: string;
  approvedAt: Date;
  endsAt: Date;
  revokedAt: Date | null;
};

/** Where an agent's login stands, as its authorization page shows it. */
export type Approval =
  /** Its code waits for the Administrator, until it expires. */
  | { kind: "Waiting"; code: string; clientName: string; expiresAt: Date }
  /** She approved it: the page completes the login, once. */
  | {
      kind: "Approved";
      request: AuthRequest;
      connection: AgentConnection;
    }
  /** Expired, already completed, or never started: the agent logs in again. */
  | { kind: "Ended" };

export type ApproveResult =
  | { ok: true; connection: AgentConnection }
  | { ok: false; error: { kind: "CodeNotApprovable" } };

/** Why a token's Agent Connection may no longer act. */
export type ConnectionRefusal =
  "AgentConnectionNotFound" | "AgentConnectionRevoked" | "AgentConnectionEnded";

export type ActiveConnectionResult =
  | {
      ok: true;
      connection: AgentConnection;
      /** Whole seconds until it ends, so no token outlives it. */
      secondsLeft: number;
    }
  | { ok: false; error: { kind: ConnectionRefusal } };

/**
 * What an agent reads when its connection is refused: the reason first, so
 * it tells the person to log in again instead of retrying.
 */
export const REFUSAL_MESSAGES: Record<ConnectionRefusal, string> = {
  AgentConnectionNotFound:
    "connection not found: log in again and have the Administrator approve the new code on her phone",
  AgentConnectionRevoked:
    "connection revoked: the Administrator revoked this Agent Connection; log in again and have her approve the new code on her phone",
  AgentConnectionEnded: `connection ended: an Agent Connection lasts ${CONNECTION_HOURS} hours after its approval; log in again and have the Administrator approve the new code on her phone`,
};

export type RevokeConnectionResult =
  | { ok: true; revokedAt: Date }
  | { ok: false; error: { kind: "AgentConnectionNotFound" } };

/** An authorization request as the OAuth provider parsed it, and start() kept it. */
const authRequest = z.looseObject({
  responseType: z.string(),
  clientId: z.string(),
  redirectUri: z.string(),
  scope: z.array(z.string()),
  state: z.string(),
  codeChallenge: z.string().optional(),
  codeChallengeMethod: z.string().optional(),
  resource: z.string().optional(),
  issuer: z.string().optional(),
}) satisfies z.ZodType<AuthRequest>;

const connectionRow = z.object({
  id: z.string(),
  client_name: z.string(),
  user_id: z.string(),
  approved_at: z.number(),
  ends_at: z.number(),
  revoked_at: z.number().nullable(),
});

function toConnection(row: unknown): AgentConnection {
  const connection = connectionRow.parse(row);
  return {
    id: connection.id,
    clientName: connection.client_name,
    userId: connection.user_id,
    approvedAt: new Date(connection.approved_at),
    endsAt: new Date(connection.ends_at),
    revokedAt:
      connection.revoked_at === null ? null : new Date(connection.revoked_at),
  };
}

/**
 * The code an authorization page shows, derived from its secret, so the page
 * shows it again on every refresh while the access database keeps only hashes.
 */
function codeFor(secret: string) {
  return codeFrom(createHash("sha256").update(`code:${secret}`).digest());
}

/**
 * Agent Connections and the logins that create them, kept in the access
 * database beside the Devices: an agent's authorization page shows a short
 * code, and the Administrator's Device approves it.
 */
export function createAgentConnections(db: Client, clock: Clock) {
  async function connection(id: string) {
    const { rows } = await db.execute({
      sql: `select id, client_name, user_id, approved_at, ends_at, revoked_at
            from agent_connections where id = ?`,
      args: [id],
    });
    return rows[0] ? toConnection(rows[0]) : null;
  }

  return {
    /** Creates the tables when the access database is new. */
    async prepare() {
      await db.batch(
        [
          `create table if not exists agent_connections (
            id text primary key,
            client_name text not null,
            user_id text not null,
            approved_by text not null references devices (id),
            approved_at integer not null,
            ends_at integer not null,
            revoked_at integer
          )`,
          `create table if not exists agent_approvals (
            secret_hash text primary key,
            code_hash text not null unique,
            client_name text not null,
            request text not null,
            expires_at integer not null,
            connection_id text references agent_connections (id),
            completed_at integer
          )`,
        ],
        "write",
      );
    },

    /**
     * Starts an agent's login: a secret for its authorization page, whose
     * code the Administrator types on her Device within a few minutes.
     */
    async start(clientName: string, request: AuthRequest) {
      const secret = randomBytes(32).toString("base64url");
      const now = clock.now().getTime();
      const expiresAt = now + APPROVAL_MINUTES * 60_000;
      // Anyone may open the authorization page, so old logins do not pile up.
      await db.execute({
        sql: "delete from agent_approvals where expires_at < ?",
        args: [now - APPROVAL_KEPT_HOURS * 60 * 60_000],
      });
      await db.execute({
        sql: `insert into agent_approvals (secret_hash, code_hash, client_name, request, expires_at)
              values (?, ?, ?, ?, ?)`,
        args: [
          hash(secret),
          hash(normalizeCode(codeFor(secret))),
          clientName,
          JSON.stringify(request),
          expiresAt,
        ],
      });
      return { secret };
    },

    /**
     * The login an unexpired, unused code belongs to, as her Device shows it
     * before she confirms: the agent's name and the host it returns to, so
     * she approves only the login she started.
     */
    async waitingFor(
      code: string,
    ): Promise<{ clientName: string; returnsTo: string } | null> {
      const { rows } = await db.execute({
        sql: `select client_name, request from agent_approvals
              where code_hash = ? and connection_id is null and expires_at > ?`,
        args: [hash(normalizeCode(code)), clock.now().getTime()],
      });
      const found = z
        .object({ client_name: z.string(), request: z.string() })
        .safeParse(rows[0]);
      if (!found.success) return null;
      const { redirectUri } = authRequest.parse(JSON.parse(found.data.request));
      return {
        clientName: found.data.client_name,
        returnsTo: new URL(redirectUri).hostname,
      };
    },

    /**
     * The Administrator approves an unexpired, unused code from her Device:
     * an Agent Connection that acts as her for 12 hours.
     */
    async approve(input: {
      code: string;
      userId: string;
      deviceId: string;
    }): Promise<ApproveResult> {
      const id = randomUUID();
      const now = clock.now().getTime();
      const codeHash = hash(normalizeCode(input.code));
      // One write transaction: the connection is created and the code used, or neither.
      const [created] = await db.batch(
        [
          {
            sql: `insert into agent_connections (id, client_name, user_id, approved_by, approved_at, ends_at)
                  select ?, client_name, ?, ?, ?, ? from agent_approvals
                  where code_hash = ? and connection_id is null and expires_at > ?
                  returning id, client_name, user_id, approved_at, ends_at, revoked_at`,
            args: [
              id,
              input.userId,
              input.deviceId,
              now,
              now + CONNECTION_HOURS * 60 * 60_000,
              codeHash,
              now,
            ],
          },
          {
            sql: `update agent_approvals set connection_id = ?1
                  where code_hash = ?2 and exists (select 1 from agent_connections where id = ?1)`,
            args: [id, codeHash],
          },
        ],
        "write",
      );
      const row = created?.rows[0];
      if (!row) return { ok: false, error: { kind: "CodeNotApprovable" } };
      return { ok: true, connection: toConnection(row) };
    },

    /**
     * Where the login behind an authorization page stands. Approved is
     * answered once: the page completes the login with it.
     */
    async approval(secret: string): Promise<Approval> {
      const secretHash = hash(secret);
      const { rows: completed } = await db.execute({
        sql: `update agent_approvals set completed_at = ?
              where secret_hash = ? and connection_id is not null and completed_at is null
              returning request, connection_id`,
        args: [clock.now().getTime(), secretHash],
      });
      const approved = z
        .object({ request: z.string(), connection_id: z.string() })
        .safeParse(completed[0]);
      if (approved.success) {
        const approvedConnection = await connection(
          approved.data.connection_id,
        );
        if (!approvedConnection) return { kind: "Ended" };
        return {
          kind: "Approved",
          request: authRequest.parse(JSON.parse(approved.data.request)),
          connection: approvedConnection,
        };
      }
      const { rows } = await db.execute({
        sql: `select client_name, expires_at from agent_approvals
              where secret_hash = ? and connection_id is null and expires_at > ?`,
        args: [secretHash, clock.now().getTime()],
      });
      const waiting = z
        .object({ client_name: z.string(), expires_at: z.number() })
        .safeParse(rows[0]);
      if (!waiting.success) return { kind: "Ended" };
      return {
        kind: "Waiting",
        code: codeFor(secret),
        clientName: waiting.data.client_name,
        expiresAt: new Date(waiting.data.expires_at),
      };
    },

    /** The Agent Connection a token names, while it may still act. */
    async active(id: string): Promise<ActiveConnectionResult> {
      const found = await connection(id);
      if (!found)
        return { ok: false, error: { kind: "AgentConnectionNotFound" } };
      if (found.revokedAt)
        return { ok: false, error: { kind: "AgentConnectionRevoked" } };
      const left = found.endsAt.getTime() - clock.now().getTime();
      if (left <= 0)
        return { ok: false, error: { kind: "AgentConnectionEnded" } };
      return {
        ok: true,
        connection: found,
        secondsLeft: Math.floor(left / 1000),
      };
    },

    /** Every Agent Connection ever approved, ended and revoked ones included, newest first. */
    async list(): Promise<AgentConnection[]> {
      const { rows } = await db.execute(
        `select id, client_name, user_id, approved_at, ends_at, revoked_at
         from agent_connections order by approved_at desc, id`,
      );
      return rows.map(toConnection);
    },

    /**
     * Revokes an Agent Connection: its next call is refused. Revoking it
     * again keeps the first time.
     */
    async revoke(id: string): Promise<RevokeConnectionResult> {
      const { rows } = await db.execute({
        sql: `update agent_connections set revoked_at = coalesce(revoked_at, ?)
              where id = ? returning revoked_at`,
        args: [clock.now().getTime(), id],
      });
      const revokedAt = rows[0]?.["revoked_at"];
      if (revokedAt == null)
        return { ok: false, error: { kind: "AgentConnectionNotFound" } };
      return { ok: true, revokedAt: new Date(Number(revokedAt)) };
    },
  };
}

export type AgentConnections = ReturnType<typeof createAgentConnections>;
