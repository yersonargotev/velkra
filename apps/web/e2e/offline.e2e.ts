import { expect, test } from "@playwright/test";

test("the installed app opens Home with the network disabled", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);
  await page.reload();

  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
});

test("the app is installable", async ({ page }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBeTruthy();

  const manifest = await (await page.request.get(href!)).json();
  expect(manifest).toMatchObject({
    name: "Velkra",
    display: "standalone",
    start_url: "/",
  });
  expect(manifest.icons.length).toBeGreaterThan(0);
});

test("React Compiler memoizes the Home screen", async ({ page }) => {
  await page.goto("/");
  const heading = page.getByRole("heading", { name: "Inicio" });
  await expect(heading).toBeVisible();

  // A component compiled by React Compiler keeps its memo cache on its fiber.
  const memoized = await heading.evaluate((element) => {
    const fiberKey = Object.keys(element).find((key) =>
      key.startsWith("__reactFiber$"),
    );
    type Fiber = {
      type: unknown;
      updateQueue?: { memoCache?: unknown } | null;
      return: Fiber | null;
    };
    let fiber = fiberKey
      ? ((element as unknown as Record<string, Fiber>)[fiberKey] ?? null)
      : null;
    while (fiber) {
      if (typeof fiber.type === "function" && fiber.updateQueue?.memoCache)
        return true;
      fiber = fiber.return;
    }
    return false;
  });

  expect(memoized).toBe(true);
});
