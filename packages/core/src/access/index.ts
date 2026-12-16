/**
 * Access: Devices, their enrollment and revocation, the Register Device, Users
 * with their roles and personal PINs, their removal, the sessions Users unlock
 * on a Device, and the Authorizations an Administrator grants in person inside
 * them.
 */
export {
  designateRegisterDevice,
  type DesignateRegisterDeviceError,
  listRevokedDevices,
  recordDeviceRevocation,
  type RecordDeviceRevocationError,
  type RegisterDevice,
  registerDevice,
  type RevokedDevice,
} from "./devices";
export { PIN_LENGTH } from "./pin";
export {
  authorize,
  type AuthorizeError,
  changePin,
  type ChangePinError,
  createFirstAdministrator,
  type CreateFirstAdministratorError,
  createUser,
  type CreateUserError,
  listAllUsers,
  listUsers,
  removeUser,
  type RemoveUserError,
  type Session,
  sessionIdle,
  type StoreUser,
  type UnlockError,
  unlockSession,
  type User,
} from "./users";

/** The letters that start every receipt number a Device issues, as the "A" in "A-000123". */
export type ReceiptPrefix = string & { readonly __brand: "ReceiptPrefix" };

export type ReceiptPrefixResult =
  | { ok: true; prefix: ReceiptPrefix }
  | { ok: false; error: { kind: "ReceiptPrefixInvalid" } };

/**
 * Reads the receipt prefix the Administrator assigns to a Device: one to three
 * letters, A to Z, kept in capitals.
 */
export function parseReceiptPrefix(input: string): ReceiptPrefixResult {
  const prefix = input.trim().toUpperCase();
  return isReceiptPrefix(prefix)
    ? { ok: true, prefix }
    : { ok: false, error: { kind: "ReceiptPrefixInvalid" } };
}

function isReceiptPrefix(prefix: string): prefix is ReceiptPrefix {
  return /^[A-Z]{1,3}$/.test(prefix);
}
