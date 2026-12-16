import { useSyncExternalStore } from "react";
import { z } from "zod";

import { type Session, sessionIdle, unlockSession } from "@velkra/core/access";
import type { Actor } from "@velkra/core/events";

import { devicePorts } from "./device-ports";
import { enrollment } from "./enrollment";

/**
 * Who is using this Device: the User who unlocked it with their PIN, until
 * they switch Users or leave it idle for 10 minutes. The session lives in this
 * tab's sessionStorage, so it survives a reload but not closing the app.
 */
const SESSION_KEY = "velkra.session";
/** How often an open app checks whether its session went idle. */
const IDLE_CHECK_MS = 5_000;

const storedSchema = z.object({
  actor: z.object({
    userId: z.string(),
    role: z.enum(["administrator", "seller"]),
    deviceId: z.string(),
  }),
  name: z.string(),
  /** UTC milliseconds since the epoch of the User's last tap or key. */
  lastActiveAt: z.number(),
});
type Stored = z.infer<typeof storedSchema>;

function read(): Stored | null {
  try {
    const stored = storedSchema.safeParse(
      JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null"),
    );
    return stored.success ? stored.data : null;
  } catch {
    return null;
  }
}

function idle(stored: Stored) {
  return sessionIdle(new Date(stored.lastActiveAt), new Date());
}

const listeners = new Set<() => void>();
let current: Session | null = null;
{
  const stored = read();
  if (stored && !idle(stored))
    current = { actor: stored.actor, name: stored.name };
}

function save(session: Session | null) {
  if (session)
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ ...session, lastActiveAt: Date.now() } satisfies Stored),
    );
  else sessionStorage.removeItem(SESSION_KEY);
  current = session;
}

function announce() {
  for (const listener of listeners) listener();
}

/** Locks the session: the next User unlocks with their own PIN. */
export function lockSession() {
  if (!current) return;
  save(null);
  announce();
}

/** Locks an idle session; otherwise counts this moment as activity when asked to. */
function checkIdle({ active }: { active: boolean }) {
  const stored = read();
  if (current && (!stored || idle(stored))) lockSession();
  else if (current && active) save(current);
}

function onActivity() {
  checkIdle({ active: true });
}

let watching = false;
/** Starts watching for activity and idleness, once. */
function watchIdle() {
  if (watching) return;
  watching = true;
  // Capture, so no screen can swallow the tap that keeps a session alive.
  window.addEventListener("pointerdown", onActivity, { capture: true });
  window.addEventListener("keydown", onActivity, { capture: true });
  // A phone asleep runs no timers: check as soon as the app is seen again.
  document.addEventListener("visibilitychange", () =>
    checkIdle({ active: false }),
  );
  setInterval(() => checkIdle({ active: false }), IDLE_CHECK_MS);
}

function subscribe(listener: () => void) {
  watchIdle();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The unlocked session, or null while the Device is locked. */
export function useSession() {
  return useSyncExternalStore(subscribe, () => current);
}

/** This enrolled Device's id. */
export function thisDeviceId() {
  const enrolled = enrollment();
  if (!enrolled) throw new Error("This Device is not enrolled.");
  return enrolled.deviceId;
}

/** Unlocks a User's session on this Device, offline, with their PIN. */
export async function unlock(userId: string, pin: string) {
  const result = await unlockSession(devicePorts, thisDeviceId(), {
    userId,
    pin,
  });
  if (result.ok) {
    save(result.session);
    announce();
  }
  return result;
}

/** Who performs a command: the User of the unlocked session, on this Device. */
export function currentActor(): Actor {
  if (!current) throw new Error("This Device is locked.");
  return current.actor;
}
