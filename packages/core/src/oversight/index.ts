/**
 * Oversight: what the Administrator watches over. So far, the Activity
 * History: who recorded, corrected, or authorized each record, on which
 * Device, and when; and the Review List of records flagged for her attention.
 */
import { listAllUsers } from "../access";
import type { Actor, ArrivedEvent, Ports } from "../events";

export {
  expenseThreshold,
  type FlaggedRecord,
  markReviewed,
  type MarkReviewedError,
  type ReviewFlag,
  type ReviewItem,
  reviewList,
  setExpenseThreshold,
  type SetExpenseThresholdError,
} from "./review-list";

/** A User as the Activity History names them; null for one this Device does not know. */
export type ActivityPerson = { id: string; name: string | null };

export type ActivityEntry = {
  /** The Business Event. */
  id: string;
  /** Its type, such as `ExpenseRecorded`. */
  type: string;
  /** Who recorded it. */
  by: ActivityPerson;
  deviceId: string;
  /** When the Device recorded it. */
  deviceTime: Date;
  /** The Device time's date in America/Bogota, as `2026-12-15`. */
  date: string;
  /** When it reached the Store's database, once this Device has that stamp. */
  arrivedAt: Date | null;
  /** The event it corrects, and why. */
  correction: { corrects: string; reason: string | null } | null;
  /** The Administrator who approved it in person, and why. */
  authorization: { by: ActivityPerson; reason: string } | null;
};

export type ActivityFilter = {
  /** Who recorded, corrected, or authorized it. */
  userId?: string;
  type?: string;
  /** A date in America/Bogota, as `2026-12-15`. */
  date?: string;
};

export type ActivityHistoryError = { kind: "AdministratorOnly" };

const bogotaDate = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "America/Bogota",
});

/** Every Business Event this Device holds, newest first. Administrators only. */
export async function activityHistory(
  { events }: Pick<Ports, "events">,
  actor: Actor,
): Promise<
  | { ok: true; entries: ActivityEntry[] }
  | { ok: false; error: ActivityHistoryError }
> {
  if (actor.role !== "administrator")
    return { ok: false, error: { kind: "AdministratorOnly" } };
  const [all, users] = await Promise.all([
    events.all(),
    listAllUsers({ events }),
  ]);
  const names = new Map(users.map((user) => [user.id, user.name]));
  const person = (id: string): ActivityPerson => ({
    id,
    name: names.get(id) ?? null,
  });
  return {
    ok: true,
    entries: all.map((event) => toEntry(event, person)).toReversed(),
  };
}

/** The entries that match every filter given. */
export function filterActivity(
  entries: ActivityEntry[],
  { userId, type, date }: ActivityFilter,
) {
  return entries.filter(
    (entry) =>
      (!userId ||
        entry.by.id === userId ||
        entry.authorization?.by.id === userId) &&
      (!type || entry.type === type) &&
      (!date || entry.date === date),
  );
}

function toEntry(
  event: ArrivedEvent,
  person: (id: string) => ActivityPerson,
): ActivityEntry {
  return {
    id: event.id,
    type: event.type,
    by: person(event.userId),
    deviceId: event.deviceId,
    deviceTime: event.deviceTime,
    date: bogotaDate.format(event.deviceTime),
    arrivedAt: event.arrivedAt,
    correction:
      event.corrects === null
        ? null
        : { corrects: event.corrects, reason: reasonOf(event.payload) },
    authorization:
      event.authorization === null
        ? null
        : {
            by: person(event.authorization.authorizedBy),
            reason: event.authorization.reason,
          },
  };
}

/** A correction's reason, which its payload carries as `reason`. */
function reasonOf(payload: unknown) {
  return typeof payload === "object" &&
    payload !== null &&
    "reason" in payload &&
    typeof payload.reason === "string"
    ? payload.reason
    : null;
}
