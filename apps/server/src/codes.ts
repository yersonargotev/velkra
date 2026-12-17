import { createHash, randomBytes } from "node:crypto";

/** Easy to read aloud and type: no 0/O or 1/I/L. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** How the access database keeps codes and credentials: only their hash. */
export function hash(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

/** Codes are compared in capitals without spaces or dashes, as people type them. */
export function normalizeCode(code: string) {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Eight characters of the alphabet from eight bytes, as `ABCD-EFGH`. */
export function codeFrom(bytes: Uint8Array) {
  const letters = Array.from(
    bytes.subarray(0, 8),
    (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length],
  ).join("");
  return `${letters.slice(0, 4)}-${letters.slice(4)}`;
}

/** A new random code, as `ABCD-EFGH`. */
export function newCode() {
  return codeFrom(randomBytes(8));
}
