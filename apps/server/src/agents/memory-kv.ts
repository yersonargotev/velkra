/**
 * The part of a Workers KV namespace the OAuth provider uses: it keeps
 * clients, grants, and tokens there, one namespace per Store.
 */
export interface OAuthKv {
  get(key: string, options?: unknown): Promise<unknown>;
  put(
    key: string,
    value: string,
    options?: {
      expiration?: number;
      expirationTtl?: number;
      metadata?: unknown;
    },
  ): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: {
    prefix?: string;
    limit?: number;
    cursor?: string;
  }): Promise<{
    keys: { name: string; expiration?: number; metadata?: unknown }[];
    list_complete: boolean;
    cursor?: string;
  }>;
}

type Entry = { value: string; expiresAt: number | null; metadata: unknown };

/** Whether `get` was asked for JSON, as `"json"` or `{ type: "json" }`. */
function wantsJson(options: unknown) {
  return (
    options === "json" ||
    (typeof options === "object" &&
      options !== null &&
      "type" in options &&
      options.type === "json")
  );
}

/**
 * A KV namespace in memory, for development and tests, where the API runs on
 * Bun: it forgets everything when the process ends. Expirations follow the
 * real clock, as the provider's own do.
 */
export function memoryKv(): OAuthKv {
  const entries = new Map<string, Entry>();

  function live(key: string) {
    const entry = entries.get(key);
    if (entry?.expiresAt != null && entry.expiresAt <= Date.now()) {
      entries.delete(key);
      return undefined;
    }
    return entry;
  }

  return {
    async get(key, options) {
      const entry = live(key);
      if (!entry) return null;
      return wantsJson(options) ? JSON.parse(entry.value) : entry.value;
    },
    async put(key, value, options = {}) {
      const expiresAt =
        options.expiration !== undefined
          ? options.expiration * 1000
          : options.expirationTtl !== undefined
            ? Date.now() + options.expirationTtl * 1000
            : null;
      entries.set(key, { value, expiresAt, metadata: options.metadata });
    },
    async delete(key) {
      entries.delete(key);
    },
    async list({ prefix = "", limit = 1000, cursor } = {}) {
      const names = [...entries.keys()]
        .filter((name) => name.startsWith(prefix) && live(name))
        .toSorted();
      const start = cursor ? Number(cursor) : 0;
      const page = names.slice(start, start + limit);
      const end = start + page.length;
      return {
        keys: page.map((name) => {
          const entry = entries.get(name);
          const key: { name: string; expiration?: number; metadata?: unknown } =
            { name, metadata: entry?.metadata };
          if (entry?.expiresAt != null)
            key.expiration = Math.floor(entry.expiresAt / 1000);
          return key;
        }),
        list_complete: end >= names.length,
        ...(end < names.length ? { cursor: String(end) } : {}),
      };
    },
  };
}
