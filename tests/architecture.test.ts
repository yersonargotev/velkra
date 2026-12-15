import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Each case writes a deliberate violation into a scratch repo with the same
// layout and cruises it with the real configuration, so the rules are proven
// to bite on every CI run.

const repoRoot = join(import.meta.dir, "..");
const config = join(repoRoot, ".dependency-cruiser.cjs");
const depcruise = join(repoRoot, "node_modules/.bin/depcruise");

function violatedRules(files: Record<string, string>): string[] {
  const dir = mkdtempSync(join(tmpdir(), "velkra-architecture-"));
  try {
    for (const [path, source] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), source);
    }
    const run = Bun.spawnSync(
      [depcruise, "--config", config, "--output-type", "json", "."],
      {
        cwd: dir,
      },
    );
    if (run.stdout.length === 0) throw new Error(run.stderr.toString());
    const result = JSON.parse(run.stdout.toString()) as {
      summary: { violations: { rule: { name: string } }[] };
    };
    return [
      ...new Set(
        result.summary.violations.map((violation) => violation.rule.name),
      ),
    ].toSorted();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const cashDomain = {
  "packages/core/src/cash/index.ts":
    'export { recordExpense } from "./record-expense";\n',
  "packages/core/src/cash/record-expense.ts":
    "export const recordExpense = () => 1;\n",
};

describe("architecture guardrails", () => {
  test("a domain used through its public interface passes", () => {
    expect(
      violatedRules({
        ...cashDomain,
        "packages/core/src/daily-close/index.ts":
          'import { recordExpense } from "../cash";\nexport const close = recordExpense;\n',
        "packages/core/test/cash.test.ts":
          'import { recordExpense } from "../src/cash";\nrecordExpense();\n',
      }),
    ).toEqual([]);
  });

  test("core may not import React, Drizzle, or Turso", () => {
    for (const module of [
      "react",
      "drizzle-orm/sqlite-core",
      "@tursodatabase/database",
    ]) {
      expect(
        violatedRules({
          "packages/core/src/cash/index.ts": `import "${module}";\n`,
        }),
      ).toEqual(["core-is-pure"]);
    }
  });

  test("core may not depend outward on db or ui", () => {
    for (const module of ["@velkra/db", "@velkra/ui/components/button"]) {
      expect(
        violatedRules({
          "packages/core/src/cash/index.ts": `import "${module}";\n`,
        }),
      ).toEqual(["core-depends-on-nothing-outward"]);
    }
  });

  test("ui may not depend on the domains or storage", () => {
    for (const module of ["@velkra/core/cash", "@velkra/db"]) {
      expect(
        violatedRules({
          "packages/ui/src/components/button.tsx": `import "${module}";\n`,
        }),
      ).toEqual(["ui-has-no-domain"]);
    }
  });

  test("db may not depend on ui", () => {
    expect(
      violatedRules({
        "packages/db/src/index.ts": 'import "@velkra/ui/components/button";\n',
      }),
    ).toEqual(["db-is-an-adapter"]);
  });

  test("the API may not import the design system", () => {
    expect(
      violatedRules({
        "apps/server/src/index.ts": 'import "@velkra/ui/components/button";\n',
      }),
    ).toEqual(["server-has-no-ui"]);
  });

  test("the web app may import the API's types but not its runtime code", () => {
    const api = {
      "apps/web/src/api.ts":
        'import type { App } from "../../server/src/index";\nexport type Api = App;\n',
    };
    const server = {
      "apps/server/src/index.ts":
        "export type App = { ok: true };\nexport const app = 1;\n",
    };
    expect(violatedRules({ ...server, ...api })).toEqual([
      "workspaces-meet-through-packages",
    ]);
    expect(
      violatedRules({
        ...server,
        "apps/web/src/api.ts":
          'import { app } from "../../server/src/index";\nexport const x = app;\n',
      }),
    ).toEqual([
      "web-uses-server-types-only",
      "workspaces-meet-through-packages",
    ]);
  });

  test("workspaces never reach each other through relative paths", () => {
    expect(
      violatedRules({
        "packages/db/src/index.ts": "export const db = 1;\n",
        "apps/server/src/index.ts":
          'import { db } from "../../../packages/db/src/index";\nexport const x = db;\n',
      }),
    ).toEqual(["workspaces-meet-through-packages"]);
  });

  test("a core domain may not import another domain's internals", () => {
    expect(
      violatedRules({
        ...cashDomain,
        "packages/core/src/daily-close/index.ts":
          'import { recordExpense } from "../cash/record-expense";\nexport const close = recordExpense;\n',
      }),
    ).toEqual(["core-domain-internals"]);
  });

  test("core tests go through a domain's public interface", () => {
    expect(
      violatedRules({
        ...cashDomain,
        "packages/core/test/cash.test.ts":
          'import { recordExpense } from "../src/cash/record-expense";\nrecordExpense();\n',
      }),
    ).toEqual(["core-internals-from-outside"]);
  });

  test("a web slice may not import another domain's internals", () => {
    expect(
      violatedRules({
        "apps/web/src/features/cash/record-expense/index.tsx":
          'export { ExpenseForm } from "./expense-form";\n',
        "apps/web/src/features/cash/record-expense/expense-form.tsx":
          "export const ExpenseForm = () => null;\n",
        "apps/web/src/features/sales/record-sale/index.tsx":
          'import { ExpenseForm } from "../../cash/record-expense/expense-form";\nexport const RecordSale = ExpenseForm;\n',
      }),
    ).toEqual(["feature-domain-internals"]);
  });

  test("routes use a slice only through its index file", () => {
    expect(
      violatedRules({
        "apps/web/src/features/cash/record-expense/index.tsx":
          'export { ExpenseForm } from "./expense-form";\n',
        "apps/web/src/features/cash/record-expense/expense-form.tsx":
          "export const ExpenseForm = () => null;\n",
        "apps/web/src/routes/index.tsx":
          'import { ExpenseForm } from "../features/cash/record-expense/expense-form";\nexport const Route = ExpenseForm;\n',
      }),
    ).toEqual(["feature-internals-from-outside"]);
  });

  test("adapters may not import features", () => {
    expect(
      violatedRules({
        "apps/web/src/features/cash/record-expense/index.tsx":
          "export const RecordExpense = () => null;\n",
        "apps/web/src/adapters/print.ts":
          'import { RecordExpense } from "../features/cash/record-expense/index";\nexport const x = RecordExpense;\n',
      }),
    ).toEqual(["adapters-never-import-features"]);
  });

  test("modules may not depend on each other in a cycle", () => {
    expect(
      violatedRules({
        "packages/core/src/cash/index.ts":
          'import { b } from "./b";\nexport const a = b;\n',
        "packages/core/src/cash/b.ts":
          'import { a } from "./index";\nexport const b = () => a;\n',
      }),
    ).toEqual(["no-circular"]);
  });

  test("features may not import routes", () => {
    expect(
      violatedRules({
        "apps/web/src/routes/index.tsx": "export const Route = 1;\n",
        "apps/web/src/features/cash/record-expense/index.tsx":
          'import { Route } from "../../../routes/index";\nexport const x = Route;\n',
      }),
    ).toEqual(["features-never-import-routes"]);
  });
});
