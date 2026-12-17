/**
 * Issues the single-use bootstrap code that enrolls a Store's first Device, or
 * a new first Device after losing every one. Run it on the server:
 *
 *   bun run bootstrap-code [receipt prefix, default A]
 */
import { openAccessDatabase } from "./open-registry";

const prefix = process.argv[2] ?? "A";
const { devices } = await openAccessDatabase({ now: () => new Date() });
const result = await devices.issueBootstrapCode(prefix);

if (!result.ok) {
  console.error(
    result.error.kind === "ReceiptPrefixTaken"
      ? `The receipt prefix ${prefix} already belongs to a Device. Choose another.`
      : "A receipt prefix is one to three letters, A to Z.",
  );
  process.exit(1);
}

console.log(result.issued.code);
console.error(
  `Bootstrap code for receipt prefix ${prefix.toUpperCase()}, single use, valid until ${result.issued.expiresAt.toISOString()}.`,
);
