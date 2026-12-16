/**
 * Personal PINs: four digits, kept only as slow, salted hashes (PBKDF2 with
 * SHA-256 through Web Crypto, in the browser and in Bun alike). The hashes sync
 * to every Device, so each one verifies a PIN offline.
 */

/** OWASP's 2023 work factor for PBKDF2-HMAC-SHA256. */
const ITERATIONS = 600_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;

export type PinHash = {
  algorithm: "PBKDF2-SHA256";
  iterations: number;
  /** Hex. */
  salt: string;
  /** Hex. */
  hash: string;
};

/** How many digits a personal PIN has. */
export const PIN_LENGTH = 4;

export function isPin(pin: string) {
  return pin.length === PIN_LENGTH && /^\d+$/.test(pin);
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function fromHex(hex: string) {
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) =>
    Number.parseInt(pair, 16),
  );
}

async function derive(
  pin: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    HASH_BITS,
  );
  return new Uint8Array(bits);
}

export async function hashPin(pin: string): Promise<PinHash> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  return {
    algorithm: "PBKDF2-SHA256",
    iterations: ITERATIONS,
    salt: toHex(salt),
    hash: toHex(await derive(pin, salt, ITERATIONS)),
  };
}

export async function pinMatches(pin: string, stored: PinHash) {
  const derived = toHex(
    await derive(pin, fromHex(stored.salt), stored.iterations),
  );
  // Compared in full, whatever differs first.
  let difference = derived.length ^ stored.hash.length;
  for (let i = 0; i < derived.length; i++)
    difference |= derived.charCodeAt(i) ^ (stored.hash.charCodeAt(i) || 0);
  return difference === 0;
}

export function isPinHash(value: unknown): value is PinHash {
  return (
    typeof value === "object" &&
    value !== null &&
    "algorithm" in value &&
    value.algorithm === "PBKDF2-SHA256" &&
    "iterations" in value &&
    Number.isSafeInteger(value.iterations) &&
    "salt" in value &&
    typeof value.salt === "string" &&
    "hash" in value &&
    typeof value.hash === "string"
  );
}
