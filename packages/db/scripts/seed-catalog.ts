/**
 * Fills a Store's Turso database with a sample catalog, to measure the app
 * with as many Products as the Store will have (the search target is 5,000):
 *
 *   bun run db:seed-catalog http://127.0.0.1:8081 5000
 *
 * SYNC_AUTH_TOKEN authenticates with Turso Cloud; a local sync server needs none.
 *
 * It writes through Turso Sync, the way a Device does, so every Device that
 * syncs with the database receives the Products. Ten Categories hold Products
 * named `<kind> <brand> M<n>`, with the reference `VK-<n>` (four digits): for
 * the zero-based i, its kind and Category are KINDS[i % 10], its brand
 * BRANDS[floor(i / 10) % 8], and its color COLORS[floor(i / 80) % 6].
 * Each has a Reference Price, so none waits in the Review List. Use it on a
 * test or verification Store only, never on the Store's own.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { connect } from "@tursodatabase/sync";
import { drizzle } from "drizzle-orm/tursodatabase/database";
import { migrate } from "drizzle-orm/tursodatabase/migrator";

import { createCategory, createProduct } from "@velkra/core/catalog";
import type { Actor, Ports } from "@velkra/core/events";

import { createEventStore } from "../src/event-store";

const KINDS = [
  ["Nevera", "Neveras"],
  ["Lavadora", "Lavadoras"],
  ["Televisor", "Televisores"],
  ["Estufa", "Estufas"],
  ["Sofá", "Salas"],
  ["Comedor", "Comedores"],
  ["Colchón", "Colchones"],
  ["Cama", "Camas"],
  ["Horno microondas", "Hornos"],
  ["Licuadora", "Licuadoras"],
] as const;
const BRANDS = [
  "Haceb",
  "Samsung",
  "Mabe",
  "LG",
  "Whirlpool",
  "Challenger",
  "Kalley",
  "Spring",
];
const COLORS = ["Blanco", "Negro", "Gris", "Plateado", "Café", "Rojo"];

/** The sample catalog's author: an Administrator on no enrolled Device. */
const seeder: Actor = {
  userId: "seed-catalog",
  role: "administrator",
  deviceId: "seed-catalog",
};

/** Creates `count` Products in ten Categories on the database at `url`. */
export async function seedCatalog(
  url: string,
  count: number,
  authToken?: string,
) {
  const work = mkdtempSync(join(tmpdir(), "velkra-seed-"));
  try {
    const client = await connect({
      path: join(work, "seed.db"),
      url,
      authToken,
      clientName: "velkra-seed-catalog",
    });
    try {
      await client.pull();
      const db = drizzle({ client });
      await migrate(db, {
        migrationsFolder: join(import.meta.dir, "../src/migrations"),
      });
      const ports: Ports = {
        events: createEventStore(db),
        clock: { now: () => new Date() },
        ids: { next: () => crypto.randomUUID() },
      };
      const categories: string[] = [];
      for (const [, name] of KINDS) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- one after another
        const created = await createCategory(ports, seeder, {
          name,
          attributes: [],
          serializedByDefault: false,
        });
        if (!created.ok) throw new Error(`No Category ${name}.`);
        categories.push(created.category.id);
      }
      await client.exec("BEGIN");
      for (let i = 0; i < count; i++) {
        const k = i % KINDS.length;
        const [kind] = KINDS[k] ?? [];
        const brand = BRANDS[Math.floor(i / KINDS.length) % BRANDS.length];
        const color =
          COLORS[Math.floor(i / KINDS.length / BRANDS.length) % COLORS.length];
        const categoryId = categories[k];
        if (!kind || !brand || !color || !categoryId)
          throw new Error(`No sample for Product ${i}.`);
        const n = String(i + 1).padStart(4, "0");
        // oxlint-disable-next-line eslint/no-await-in-loop -- one after another
        const created = await createProduct(ports, seeder, {
          name: `${kind} ${brand} M${n}`,
          brand,
          reference: `VK-${n}`,
          color,
          categoryId,
          attributes: [],
          photo: null,
          serialized: null,
          referencePrice: 100_000 + (i % 50) * 10_000,
        });
        if (!created.ok) throw new Error(`No Product ${n}.`);
      }
      await client.exec("COMMIT");
      await client.push();
    } finally {
      await client.close();
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [url = "", count = ""] = process.argv.slice(2);
  if (!url || !/^\d+$/.test(count)) {
    console.error("Usage: bun run db:seed-catalog <sync-url> <count>");
    process.exit(1);
  }
  const started = performance.now();
  await seedCatalog(
    url,
    Number(count),
    process.env["SYNC_AUTH_TOKEN"] || undefined,
  );
  console.log(
    `Seeded ${count} Products into ${url} in ${Math.round(performance.now() - started)} ms.`,
  );
}
