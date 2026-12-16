/**
 * Business Events and the three ports through which core reaches the outside
 * world: the EventStore, the Clock, and the IdGenerator (ADR 0003).
 */

export type Role = "administrator" | "seller";

/** An Administrator's in-person approval of one restricted action. */
export type Authorization = {
  authorizedBy: string;
  reason: string;
};

/**
 * Who performs a command, and on which Device, with the Authorization an
 * Administrator granted in person for it, when one was.
 */
export type Actor = {
  userId: string;
  role: Role;
  deviceId: string;
  authorization?: Authorization;
};

/** A Business Event as a command records it, before the EventStore numbers it. */
export type NewBusinessEvent = {
  /** A client-generated UUID. */
  id: string;
  type: string;
  domain: string;
  payload: unknown;
  /**
   * The event this one corrects, for reversals and voids. A correction's
   * payload carries its reason as `reason`.
   */
  corrects: string | null;
  userId: string;
  deviceId: string;
  /** When the Device recorded the event. */
  deviceTime: Date;
  authorization: Authorization | null;
};

/** An insert-only Business Event row (ADR 0002). */
export type BusinessEvent = NewBusinessEvent & {
  /** The Device's own sequence number: 1, 2, 3… per Device. */
  deviceSeq: number;
};

/**
 * A Business Event with when it reached the Store's database, as this Device
 * last synced that stamp; null until then, or where the Store stamps no
 * arrivals.
 */
export type ArrivedEvent = BusinessEvent & { arrivedAt: Date | null };

export interface EventStore {
  /** Inserts the event and numbers it with the next sequence of its Device. */
  append(event: NewBusinessEvent): Promise<BusinessEvent>;
  /** Every event of one type, oldest first. */
  ofType(type: string): Promise<BusinessEvent[]>;
  /** One event by its id, or null when this Device does not have it. */
  byId(id: string): Promise<BusinessEvent | null>;
  /** Every event, oldest first, with when it reached the Store. */
  all(): Promise<ArrivedEvent[]>;
  /**
   * Replaces an event's payload with a copy stripped of personal data. The
   * only change a stored event ever takes (ADR 0004).
   */
  redact(id: string, payload: unknown): Promise<void>;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  /** A new UUID. */
  next(): string;
}

/** What a command needs from the outside world. */
export type Ports = {
  events: EventStore;
  clock: Clock;
  ids: IdGenerator;
};
