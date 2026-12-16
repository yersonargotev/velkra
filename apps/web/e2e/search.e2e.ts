/**
 * The search target (#28): with 5,000 Products on the Device, offline, and
 * its CPU slowed to a mid-range phone's, the one search box shows a search's
 * results within 300 ms of typing it. The Products live in a Store of this
 * test's own, so the other tests' Store keeps its small catalog.
 */
import { type ChildProcess, execFileSync } from "node:child_process";
import { join } from "node:path";

import { type BrowserContext, expect, type Page, test } from "@playwright/test";

import { apiUrl, appUrl } from "./ports";
import {
  bootstrapCode,
  enroll,
  freePort,
  installed,
  newPhone,
  runDir,
  startServer,
  uniquePrefix,
} from "./support";

const repoRoot = join(import.meta.dirname, "../../..");
const PRODUCTS = 5000;
/** Chrome's CPU slowdown that Lighthouse uses for a mid-range phone. */
const MID_RANGE_CPU = 4;
const TARGET_MS = 300;

const started: ChildProcess[] = [];
const phones: BrowserContext[] = [];
// The phone keeps syncing through its route to this test's API, so it
// closes before the servers stop.
test.afterEach(async () => {
  await Promise.all(phones.splice(0).map((phone) => phone.close()));
  for (const child of started.splice(0)) child.kill();
});

function catalog(page: Page) {
  return page.getByRole("region", { name: "Catálogo" });
}

/**
 * Types `query` into the search box and measures, on the phone's own clock,
 * the time from its input to the frame after the Catálogo shows `summary`
 * with `items` Products.
 */
async function searchTime(
  page: Page,
  query: string,
  expected: { summary: string; items: number },
) {
  const box = page.getByRole("searchbox", { name: "Buscar productos" });
  const list = catalog(page);
  await box.fill("");
  await expect(list).not.toContainText(/encontrados?|Nada coincide/);
  const input = await box.elementHandle();
  await list.evaluate(
    (region, [field, { summary, items }]) => {
      delete region.dataset.searchMs;
      let typed = 0;
      field?.addEventListener(
        "input",
        () => {
          typed = performance.now();
        },
        { once: true },
      );
      const observer = new MutationObserver(() => {
        if (
          typed === 0 ||
          !region.textContent?.includes(summary) ||
          region.querySelectorAll("li").length !== items
        )
          return;
        observer.disconnect();
        requestAnimationFrame(() =>
          setTimeout(() => {
            region.dataset.searchMs = String(performance.now() - typed);
          }),
        );
      });
      observer.observe(region, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    },
    [input, expected] as const,
  );
  await box.fill(query);
  await expect(list).toHaveAttribute("data-search-ms", /\d/);
  return Number(await list.getAttribute("data-search-ms"));
}

/**
 * Types `query` one key at a time and measures, for each key, the time from
 * its input to the frame after it: React renders a typed value before the
 * browser paints its next frame, so that frame shows the key's results.
 */
async function keystrokeTimes(page: Page, query: string) {
  const box = page.getByRole("searchbox", { name: "Buscar productos" });
  await box.fill("");
  await box.evaluate((input) => {
    const times: number[] = [];
    input.addEventListener("input", () => {
      const typed = performance.now();
      requestAnimationFrame(() =>
        setTimeout(() => {
          times.push(performance.now() - typed);
          input.dataset.keystrokeMs = times.join(" ");
        }),
      );
    });
  });
  await box.pressSequentially(query);
  await expect(box).toHaveAttribute(
    "data-keystroke-ms",
    new RegExp(`^(\\S+ ){${query.length - 1}}\\S+$`),
  );
  const times = await box.getAttribute("data-keystroke-ms");
  return (times ?? "").split(" ").map(Number);
}

test(`a search over ${PRODUCTS} Products shows its results offline within ${TARGET_MS} ms on a mid-range phone`, async ({
  browser,
}) => {
  test.setTimeout(240_000);

  // The Store: its own database, filled with the catalog, and its own API.
  const syncPort = await freePort();
  const syncUrl = `http://127.0.0.1:${syncPort}`;
  const id = Math.random().toString(36).slice(2, 7);
  started.push(
    await startServer(
      [
        "bun",
        "packages/db/scripts/tursodb.ts",
        join(runDir, `search-${id}.db`),
        "--sync-server",
        `127.0.0.1:${syncPort}`,
      ],
      syncUrl,
      { cwd: repoRoot },
    ),
  );
  execFileSync(
    "bun",
    ["packages/db/scripts/seed-catalog.ts", syncUrl, String(PRODUCTS)],
    { cwd: repoRoot },
  );
  const port = await freePort();
  const accessDatabase = join(runDir, `search-access-${id}.db`);
  const storeApiUrl = `http://localhost:${port}`;
  started.push(
    await startServer(["bun", "run", "src/index.ts"], storeApiUrl, {
      cwd: join(repoRoot, "apps/server"),
      env: {
        PORT: String(port),
        CORS_ORIGIN: appUrl,
        ACCESS_DATABASE_URL: `file:${accessDatabase}`,
        SYNC_URL: syncUrl,
      },
    }),
  );
  const page = await newPhone(browser);
  phones.push(page.context());
  await page.context().route(`${apiUrl}/**`, async (route) => {
    const response = await route.fetch({
      url: route.request().url().replace(apiUrl, storeApiUrl),
    });
    await route.fulfill({ response });
  });

  // The phone enrolls, downloading the catalog, then works offline.
  await enroll(page, bootstrapCode(uniquePrefix(), accessDatabase));
  await installed(page);
  await page.context().setOffline(true);
  await page.reload();
  await page.getByRole("link", { name: "Productos" }).click();
  await expect(page.getByText("5.000 productos", { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await expect(catalog(page)).toContainText("Se muestran 50 de 5.000.");

  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: MID_RANGE_CPU });

  const times = {
    // A reference: VK-4321 is the zero-based 4320th, a white Haceb fridge.
    reference: await searchTime(page, "VK-4321", {
      summary: "1 producto encontrado",
      items: 1,
    }),
    // A kind, a brand, and a color: one LG washer in each 80 Products,
    // gray in one block of 80 out of six, up to 4,991.
    words: await searchTime(page, "lavadora lg gris", {
      summary: "11 productos encontrados",
      items: 11,
    }),
    // Without its accent: eight sofas in each black block of 80.
    accents: await searchTime(page, "sofa negro", {
      summary: "88 productos encontrados",
      items: 50,
    }),
    category: await searchTime(page, "colchones", {
      summary: "500 productos encontrados",
      items: 50,
    }),
    nothing: await searchTime(page, "zzz", {
      summary: "Nada coincide con «zzz».",
      items: 0,
    }),
  };
  // Typed key by key, as a User does: each key's results show within the target.
  const typing = await keystrokeTimes(page, "lavadora lg gris");
  await expect(catalog(page)).toContainText("11 productos encontrados");
  Object.assign(times, { typing: Math.max(...typing) });
  test.info().annotations.push({
    type: "search times (ms)",
    description: JSON.stringify(times),
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

  await page
    .getByRole("searchbox", { name: "Buscar productos" })
    .fill("VK-4321");
  await expect(catalog(page).getByRole("button")).toHaveText([
    /Nevera Haceb M4321.*Neveras · Haceb · VK-4321 · Blanco/,
  ]);
  for (const [search, ms] of Object.entries(times))
    expect(ms, `${search} search time`).toBeLessThan(TARGET_MS);
});
