import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

// One access database per run, shared with the workers through the
// environment so e2e/support.ts issues bootstrap codes into it.
process.env.VELKRA_E2E_ACCESS_DB ??= join(
  tmpdir(),
  `velkra-e2e-access-${Date.now()}.db`,
);

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:4173",
    trace: "retain-on-failure",
  },
  projects: [{ name: "phone", use: { ...devices["Pixel 7"] } }],
  webServer: [
    {
      command: "bun run serve --port 4173 --strictPort",
      url: "http://localhost:4173",
      reuseExistingServer: !process.env.CI,
    },
    {
      // The API the build calls (VITE_SERVER_URL in test:e2e), with no sync server.
      command: "bun run src/index.ts",
      cwd: "../server",
      url: "http://localhost:3173",
      env: {
        PORT: "3173",
        CORS_ORIGIN: "http://localhost:4173",
        ACCESS_DATABASE_URL: `file:${process.env.VELKRA_E2E_ACCESS_DB}`,
      },
    },
  ],
});
