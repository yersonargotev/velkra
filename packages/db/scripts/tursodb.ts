/**
 * Runs Turso's tursodb CLI at the version the app's sync-wasm speaks,
 * downloading it once into node_modules/.cache and checking its SHA-256
 * against the values pinned here. Arguments pass through:
 *
 *   bun packages/db/scripts/tursodb.ts sync.db --sync-server 127.0.0.1:8081
 */
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

const VERSION = "0.8.4";

/** From the release's .sha256 files: https://github.com/tursodatabase/turso/releases/tag/v0.8.4 */
const RELEASES: Record<string, { target: string; sha256: string }> = {
  "darwin-arm64": {
    target: "aarch64-apple-darwin",
    sha256: "2325937bf6883eb5d4966f4f71fc27597c18f161b70e2d84ff011f082adedb6a",
  },
  "darwin-x64": {
    target: "x86_64-apple-darwin",
    sha256: "471de7fcb579f643128822bc4a747d2860d688aed7cf26d35fdabb7f27b1c7e3",
  },
  "linux-arm64": {
    target: "aarch64-unknown-linux-gnu",
    sha256: "cb1b806a090d422a9809185764fe0d94df594db1f5c8557d1d6cf365908a1086",
  },
  "linux-x64": {
    target: "x86_64-unknown-linux-gnu",
    sha256: "8d30a4eb1b9f1d674067cbc13c9f30c33b5448488f1a90e55deafb1c5525793b",
  },
};

const repoRoot = join(import.meta.dir, "../../..");
const cacheDir = join(repoRoot, "node_modules/.cache/tursodb", VERSION);
const binary = join(cacheDir, "tursodb");

let downloading: Promise<string> | undefined;

/**
 * The path to tursodb, downloading and verifying it on first use. Callers
 * share one download, and the binary appears only once it is whole: running
 * it while it is still being written fails with ETXTBSY.
 */
export function ensureTursodb() {
  if (existsSync(binary)) return Promise.resolve(binary);
  downloading ??= download();
  return downloading;
}

async function download() {
  const release = RELEASES[`${process.platform}-${process.arch}`];
  if (!release)
    throw new Error(
      `No tursodb ${VERSION} build for ${process.platform}-${process.arch}.`,
    );
  const archive = `turso_cli-${release.target}.tar.xz`;
  const response = await fetch(
    `https://github.com/tursodatabase/turso/releases/download/v${VERSION}/${archive}`,
  );
  if (!response.ok)
    throw new Error(`Downloading ${archive} failed: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const digest = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  if (digest !== release.sha256)
    throw new Error(
      `${archive} has SHA-256 ${digest}, expected ${release.sha256}.`,
    );

  const unpack = join(cacheDir, "unpack");
  rmSync(unpack, { recursive: true, force: true });
  mkdirSync(unpack, { recursive: true });
  await Bun.write(join(unpack, archive), bytes);
  const tar = Bun.spawnSync(["tar", "xf", archive], { cwd: unpack });
  if (tar.exitCode !== 0)
    throw new Error(`Unpacking ${archive} failed: ${tar.stderr.toString()}`);
  const unpacked = join(unpack, `turso_cli-${release.target}`, "tursodb");
  chmodSync(unpacked, 0o755);
  renameSync(unpacked, binary);
  rmSync(unpack, { recursive: true, force: true });
  return binary;
}

if (import.meta.main) {
  const child = Bun.spawn([await ensureTursodb(), ...process.argv.slice(2)], {
    stdio: ["inherit", "inherit", "inherit"],
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.on(signal, () => child.kill(signal));
  process.exit(await child.exited);
}
