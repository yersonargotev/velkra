import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

import { apiPort, appPort, appUrl, syncPort } from "./e2e/ports";

// One scratch folder per run, shared with the workers through the
// environment: the API's access database and the Store's synced database.
process.env.VELKRA_E2E_DIR ??= mkdtempSync(join(tmpdir(), "velkra-e2e-"));
const runDir = process.env.VELKRA_E2E_DIR;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: appUrl,
    trace: "retain-on-failure",
  },
  projects: [{ name: "phone", use: { ...devices["Pixel 7"] } }],
  webServer: [
    {
      command: `bun run serve --port ${appPort} --strictPort`,
      url: appUrl,
      reuseExistingServer: !process.env.CI,
    },
    {
      // A real Turso Sync server, the same engine Turso Cloud runs.
      command: `bun ../../packages/db/scripts/tursodb.ts ${join(runDir, "store.db")} --sync-server 127.0.0.1:${syncPort}`,
      port: syncPort,
    },
    {
      // The API the build calls (VITE_SERVER_URL in test:e2e).
      command: "bun run src/index.ts",
      cwd: "../server",
      url: `http://localhost:${apiPort}`,
      env: {
        PORT: String(apiPort),
        CORS_ORIGIN: appUrl,
        ACCESS_DATABASE_URL: `file:${join(runDir, "access.db")}`,
        SYNC_URL: `http://127.0.0.1:${syncPort}`,
      },
    },
  ],
});
