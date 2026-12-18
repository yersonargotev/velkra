import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import { Failure } from "./failure";

const session = z.object({
  clientId: z.string(),
  tokenEndpoint: z.string(),
  /** Where logging out revokes the tokens, when the API names one. */
  revocationEndpoint: z.string().nullable(),
  accessToken: z.string(),
  /** Absent for a login completed in its Agent Connection's last minute. */
  refreshToken: z.string().nullable(),
  /** When the access token ends, as an ISO time. */
  expiresAt: z.string(),
});

/** What logging in to a Store leaves: its OAuth client and tokens. */
export type Session = z.infer<typeof session>;

const profile = z.object({ url: z.string(), session: session.nullable() });

/** A Store the CLI reaches by name: its API, and the session while logged in. */
export type Profile = z.infer<typeof profile>;

const profilesFile = z.object({ profiles: z.record(z.string(), profile) });

const FILE = "profiles.json";

function missing(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/** Every profile, by name; none before the first login. */
export async function readProfiles(dir: string) {
  const path = join(dir, FILE);
  let text;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (missing(error)) return {};
    throw error;
  }
  let parsed;
  try {
    parsed = profilesFile.safeParse(JSON.parse(text));
  } catch {
    parsed = null;
  }
  if (!parsed?.success)
    throw new Failure(
      `${path} is not a profiles file: delete it and log in again.`,
    );
  return parsed.data.profiles;
}

/** Saves a profile, readable only by its owner, since it holds tokens. */
export async function saveProfile(dir: string, name: string, saved: Profile) {
  const profiles = { ...(await readProfiles(dir)), [name]: saved };
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, FILE);
  await writeFile(path, `${JSON.stringify({ profiles }, null, 2)}\n`, {
    mode: 0o600,
  });
  await chmod(path, 0o600);
}
