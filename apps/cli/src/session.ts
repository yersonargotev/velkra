import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

import { z } from "zod";

import { Failure } from "./failure";
import type { Profile, Session } from "./profiles";

/** What reaching a Store takes: HTTP and a clock. */
export type Http = {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  now: () => Date;
};

export type LoginDeps = Http & {
  /** Opens the authorization page in the person's browser. */
  openBrowser: (url: string) => void;
  say: (line: string) => void;
  /** The computer's name, which names the Agent Connection. */
  hostname: string;
  /** How long to wait for the Administrator's approval. */
  loginTimeoutMs: number;
};

/** The authorization server's endpoints, as its metadata names them. */
const metadata = z.object({
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
  registration_endpoint: z.string(),
  revocation_endpoint: z.string().optional(),
});

const registered = z.object({ client_id: z.string() });

const tokens = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  expires_in: z.number(),
});

/** Why the token endpoint refused, as OAuth says it. */
const oauthError = z.object({
  error: z.string().optional(),
  error_description: z.string().optional(),
});

/** Why the API refused a revoked or ended Agent Connection. */
const connectionRefusal = z.object({ error: z.string(), message: z.string() });

/** The session ended, was revoked, or never existed: only a new login helps. */
export class SessionEnded extends Failure {
  constructor(profile: string, reason: string) {
    super(`${reason}\nLog in again: velkra login --store ${profile}`);
  }
}

/** What the browser shows once the login reaches the terminal. */
const CALLBACK_PAGE = `<!doctype html><html lang="es"><meta charset="utf-8"><title>Velkra CLI</title><p>Listo: vuelve a la terminal.</p></html>`;

async function reach(http: Http, url: string, init?: RequestInit) {
  try {
    return await http.fetch(url, init);
  } catch (error) {
    throw new Failure(
      `Could not reach ${url}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** A JSON body, or null when it is none. */
async function jsonBody(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The answer `schema` reads, or a failure naming what the server said instead. */
async function answer<T>(
  response: Response,
  schema: z.ZodType<T>,
  what: string,
) {
  const body = await jsonBody(response);
  const parsed = schema.safeParse(body);
  if (!response.ok || !parsed.success)
    throw new Failure(
      `${what} failed (${response.status}): ${JSON.stringify(body)}`,
    );
  return parsed.data;
}

/** Waits on 127.0.0.1 for the authorization page to send the browser back. */
function listenForCallback() {
  let deliver: ((params: URLSearchParams) => void) | undefined;
  const params = new Promise<URLSearchParams>((resolve) => {
    deliver = resolve;
  });
  const listening = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/callback") {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, { "content-type": "text/html; charset=utf-8" })
      .end(CALLBACK_PAGE);
    deliver?.(url.searchParams);
  });
  return new Promise<{
    redirectUri: string;
    params: Promise<URLSearchParams>;
    close: () => void;
  }>((resolve, reject) => {
    listening.once("error", reject);
    listening.listen(0, "127.0.0.1", () => {
      const address = listening.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({
        redirectUri: `http://127.0.0.1:${port}/callback`,
        params,
        close: () => {
          listening.closeAllConnections();
          listening.close();
        },
      });
    });
  });
}

function timeout(ms: number) {
  return new Promise<never>((_, reject) => {
    setTimeout(
      () =>
        reject(
          new Failure(
            "No approval arrived in time: run velkra login again for a new code.",
          ),
        ),
      ms,
    ).unref();
  });
}

function sessionFrom(
  http: Http,
  issued: z.infer<typeof tokens>,
  client: Pick<Session, "clientId" | "tokenEndpoint" | "revocationEndpoint">,
  previousRefresh: string | null = null,
): Session {
  return {
    ...client,
    accessToken: issued.access_token,
    refreshToken: issued.refresh_token ?? previousRefresh,
    expiresAt: new Date(
      http.now().getTime() + issued.expires_in * 1000,
    ).toISOString(),
  };
}

/**
 * Logs in as `gh auth login` does: registers the CLI as an OAuth client,
 * opens the authorization page, whose code the Administrator approves on her
 * phone, and receives the login on a localhost redirect.
 */
export async function login(deps: LoginDeps, url: string): Promise<Session> {
  const endpoints = await answer(
    await reach(deps, `${url}/.well-known/oauth-authorization-server`),
    metadata,
    "Reading the Store's login metadata",
  );
  const callback = await listenForCallback();
  try {
    const client = await answer(
      await reach(deps, endpoints.registration_endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: `Velkra CLI en ${deps.hostname}`,
          redirect_uris: [callback.redirectUri],
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
        }),
      }),
      registered,
      "Registering the CLI",
    );
    const verifier = randomBytes(32).toString("base64url");
    const state = randomBytes(16).toString("base64url");
    const authorize = new URL(endpoints.authorization_endpoint);
    authorize.search = new URLSearchParams({
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: callback.redirectUri,
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: url,
    }).toString();

    deps.say("Opening the authorization page in your browser:");
    deps.say(`  ${authorize.href}`);
    deps.say(
      "It shows a code: the Administrator types it on her phone under Teléfonos → Conectar agente and confirms with her PIN.",
    );
    deps.openBrowser(authorize.href);

    const params = await Promise.race([
      callback.params,
      timeout(deps.loginTimeoutMs),
    ]);
    if (params.get("state") !== state)
      throw new Failure(
        "The login came back for another request: log in again.",
      );
    const code = params.get("code");
    if (!code)
      throw new Failure(
        `The login was refused: ${params.get("error_description") ?? params.get("error") ?? "no code"}`,
      );

    const issued = await answer(
      await reach(deps, endpoints.token_endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: callback.redirectUri,
          client_id: client.client_id,
          code_verifier: verifier,
          resource: url,
        }),
      }),
      tokens,
      "Exchanging the login for tokens",
    );
    return sessionFrom(deps, issued, {
      clientId: client.client_id,
      tokenEndpoint: endpoints.token_endpoint,
      revocationEndpoint: endpoints.revocation_endpoint ?? null,
    });
  } finally {
    callback.close();
  }
}

/** A fresh access token from the refresh token, until the Agent Connection ends. */
async function refreshed(http: Http, name: string, session: Session) {
  if (!session.refreshToken) throw new SessionEnded(name, "The session ended.");
  const response = await reach(http, session.tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: session.refreshToken,
      client_id: session.clientId,
    }),
  });
  const body = await jsonBody(response);
  const issued = tokens.safeParse(body);
  if (response.ok && issued.success)
    return sessionFrom(http, issued.data, session, session.refreshToken);
  const refused = oauthError.safeParse(body);
  const reason = refused.success
    ? (refused.data.error_description ?? refused.data.error)
    : undefined;
  throw new SessionEnded(name, reason ?? "The session ended.");
}

/** Leaves the access token this long before it ends, renewing it instead. */
const EARLY_MS = 30_000;

/** The message the API gives a revoked or ended Agent Connection, if it gave one. */
async function refusalMessage(response: Response) {
  const refused = connectionRefusal.safeParse(await jsonBody(response));
  return refused.success ? refused.data.message : null;
}

/**
 * Calls the Store's API with the profile's session, renewing its access
 * token when it ends, and saving what renewing gives through `save`.
 */
export async function callApi(
  http: Http,
  name: string,
  profile: Profile,
  save: (session: Session) => Promise<void>,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  let session = profile.session;
  if (!session) throw new SessionEnded(name, `Not logged in to ${name}.`);
  let renewed = false;
  const renew = async (current: Session) => {
    const next = await refreshed(http, name, current);
    await save(next);
    renewed = true;
    return next;
  };
  if (http.now().getTime() >= Date.parse(session.expiresAt) - EARLY_MS)
    session = await renew(session);

  const send = (token: string) => {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${token}`);
    return reach(http, `${profile.url}${path}`, { ...init, headers });
  };
  const response = await send(session.accessToken);
  if (response.status !== 401) return response;

  // The API names a revoked or ended Agent Connection; any other 401 is an
  // access token the server no longer takes, which renewing may fix once.
  const message = await refusalMessage(response);
  if (message) throw new SessionEnded(name, message);
  if (renewed) throw new SessionEnded(name, "The session ended.");
  const again = await send((await renew(session)).accessToken);
  if (again.status !== 401) return again;
  throw new SessionEnded(
    name,
    (await refusalMessage(again)) ?? "The session ended.",
  );
}

/** Revokes the session's tokens where the API allows it; logging out goes on regardless. */
export async function revoke(http: Http, session: Session) {
  const endpoint = session.revocationEndpoint;
  if (!endpoint) return;
  const revoked = [session.refreshToken, session.accessToken]
    .filter((token): token is string => token !== null)
    .map((token) =>
      http
        .fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token, client_id: session.clientId }),
        })
        .catch(() => null),
    );
  await Promise.all(revoked);
}
