/**
 * The measurable targets (#28, #50): with 5,000 Products on the Device,
 * offline, and its CPU slowed to a mid-range phone's, the one search box shows
 * a search's results within 300 ms of typing it, a common Sale records within
 * 30 seconds, and an Expense within 15. The Products live in a Store of this
 * test's own, so the other tests' Store keeps its small catalog. A person
 * confirms the same targets on the reference phone (#50).
 */
import { execFileSync } from "node:child_process";

import { expect, type Page, test } from "@playwright/test";

import {
  enroll,
  installed,
  type OwnStore,
  repoRoot,
  storeOfItsOwn,
} from "./support";

const PRODUCTS = 5000;
/** Chrome's CPU slowdown that Lighthouse uses for a mid-range phone. */
const MID_RANGE_CPU = 4;
const TARGET_MS = 300;
const SALE_TARGET_MS = 30_000;
const EXPENSE_TARGET_MS = 15_000;

const stores: OwnStore[] = [];
test.afterEach(async () => {
  await Promise.all(stores.splice(0).map((store) => store.stop()));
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

test(`with ${PRODUCTS} Products, offline on a mid-range phone, a search shows within ${TARGET_MS} ms, a Sale records within ${SALE_TARGET_MS / 1000} s, and an Expense within ${EXPENSE_TARGET_MS / 1000} s`, async ({
  browser,
}) => {
  test.setTimeout(240_000);

  // The Store: its own database, filled with the catalog, and its own API.
  const store = await storeOfItsOwn();
  stores.push(store);
  execFileSync(
    "bun",
    ["packages/db/scripts/seed-catalog.ts", store.syncUrl, String(PRODUCTS)],
    { cwd: repoRoot },
  );
  const page = await store.phone(browser);

  // The phone enrolls, downloading the catalog, then works offline.
  await enroll(page, store.bootstrapCode());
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

  // A common Sale: one Product found by its reference, paid in cash, then an
  // Expense, each from Home on the same slowed CPU.
  await page.getByRole("button", { name: "Volver" }).click();
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: MID_RANGE_CPU });
  const saleStarted = Date.now();
  await page.getByRole("link", { name: "Nueva venta" }).click();
  await page.getByLabel("Buscar producto").fill("VK-4321");
  await page
    .getByRole("region", { name: "Resultados" })
    .getByRole("button", { name: /Nevera Haceb M4321/ })
    .click();
  await page.getByRole("button", { name: "Cobrar" }).click();
  await page.getByRole("button", { name: /Confirmar venta/ }).click();
  // The Sale has its whole target to record, not the default 5 s: confirming
  // reads the 5,000 Products, so on a slowed CPU it alone can take seconds.
  await expect(page.getByRole("status")).toContainText("Venta registrada", {
    timeout: SALE_TARGET_MS,
  });
  const saleMs = Date.now() - saleStarted;
  await page.getByRole("button", { name: "Ir al inicio" }).click();

  const expenseStarted = Date.now();
  await page.getByRole("link", { name: "Gasto" }).click();
  await page.getByLabel("Monto del gasto").fill("12000");
  await page.getByRole("button", { name: "Transporte" }).click();
  await page.getByLabel("Descripción").fill("Taxi al banco");
  await page.getByRole("button", { name: /Registrar gasto/ }).click();
  await expect(page.getByRole("status")).toContainText("Gasto registrado", {
    timeout: EXPENSE_TARGET_MS,
  });
  const expenseMs = Date.now() - expenseStarted;
  test.info().annotations.push({
    type: "recording times (ms)",
    description: JSON.stringify({ sale: saleMs, expense: expenseMs }),
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  expect(saleMs, "Sale time").toBeLessThan(SALE_TARGET_MS);
  expect(expenseMs, "Expense time").toBeLessThan(EXPENSE_TARGET_MS);
});
