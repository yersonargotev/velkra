import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { store } from "server/test/agent-login";
import { API_ORIGIN } from "server/test/support";

import { recordExpense } from "@velkra/core/cash";
import {
  createCategory,
  createProduct,
  listProducts,
} from "@velkra/core/catalog";
import { recordSupplier } from "@velkra/core/purchasing";

import { run } from "../src/cli";

type Store = Awaited<ReturnType<typeof store>>;

/**
 * The CLI on a computer of its own, its HTTP client pointed at the
 * in-process API. Its browser is the authorization page as the developer sees
 * it, approved from the Administrator's phone, A, when `approve` says so.
 */
async function computer(setup: Store) {
  const { api, a, marta } = setup;
  const configDir = await mkdtemp(join(tmpdir(), "velkra-cli-"));
  let approve = true;
  const approvals: { clientName: string; status: number }[] = [];
  let browsing: Promise<void> = Promise.resolve();

  async function browser(url: string) {
    const started = await api.fetch(url);
    const page = new URL(started.headers.get("location") ?? "", API_ORIGIN);
    const html = await (await api.fetch(page)).text();
    const code = html.match(
      /aria-label="Código del agente">([A-Z2-9]{4}-[A-Z2-9]{4})</,
    )?.[1];
    if (!code) throw new Error(`The page shows no code:\n${html}`);
    if (!approve) return;
    const approved = await api.post(
      "/agent-connections",
      { code, userId: marta.id },
      a.deviceSecret,
    );
    approvals.push({
      clientName: String(approved.body.clientName),
      status: approved.status,
    });
    const completed = await api.fetch(page, { redirect: "manual" });
    // The browser follows the redirect to the CLI, on this computer.
    await fetch(completed.headers.get("location") ?? "");
  }

  /** What the next command reads from stdin. */
  let stdin = "";

  async function velkra(...argv: string[]) {
    let stdout = "";
    let stderr = "";
    const code = await run(argv, {
      readFile: (path) => readFile(path, "utf8"),
      readStdin: async () => stdin,
      fetch: (input, init) => api.fetch(input, init),
      now: () => api.clock.now(),
      openBrowser: (url) => {
        browsing = browser(url);
      },
      hostname: "MacBook",
      loginTimeoutMs: 2_000,
      configDir,
      stdout: (text) => {
        stdout += text;
      },
      stderr: (text) => {
        stderr += text;
      },
    });
    await browsing;
    return { code, stdout, stderr };
  }

  return {
    velkra,
    pipe: (text: string) => {
      stdin = text;
    },
    configDir,
    approvals,
    refuseApprovals: () => {
      approve = false;
    },
  };
}

/** The developer logs the CLI in to the Store as the profile `staging`. */
async function loggedIn() {
  const setup = await store();
  const cli = await computer(setup);
  const login = await cli.velkra(
    "login",
    "--store",
    "staging",
    "--url",
    API_ORIGIN,
  );
  return { ...setup, ...cli, login };
}

function json(text: string) {
  return JSON.parse(text) as Record<string, unknown>;
}

describe("velkra login opens the authorization page, and the Administrator approves it on her phone", () => {
  test("the login is saved as a profile, readable by its owner only, and names the computer", async () => {
    const { login, approvals, configDir } = await loggedIn();

    expect(login.code).toBe(0);
    expect(login.stdout).toContain(`${API_ORIGIN}/authorize?`);
    expect(login.stdout).toContain("Teléfonos → Conectar agente");
    expect(login.stdout).toEndWith(`Logged in to staging (${API_ORIGIN}).\n`);
    expect(approvals).toEqual([
      { clientName: "Velkra CLI en MacBook", status: 201 },
    ]);
    const file = await stat(join(configDir, "profiles.json"));
    expect(file.mode & 0o777).toBe(0o600);
  });

  test("a new profile needs the API's URL; a later login reuses it", async () => {
    const setup = await store();
    const cli = await computer(setup);

    const first = await cli.velkra("login", "--store", "staging");
    await cli.velkra("login", "--store", "staging", "--url", API_ORIGIN);
    const again = await cli.velkra("login", "--store", "staging");

    expect(first.code).toBe(2);
    expect(first.stderr).toContain(
      "velkra login --store staging --url <api-url>",
    );
    expect(again.code).toBe(0);
    expect(cli.approvals).toHaveLength(2);
  });

  test("a login nobody approves gives up and says to log in again", async () => {
    const setup = await store();
    const cli = await computer(setup);
    cli.refuseApprovals();

    const login = await cli.velkra(
      "login",
      "--store",
      "staging",
      "--url",
      API_ORIGIN,
    );

    expect(login.code).toBe(1);
    expect(login.stderr).toContain("run velkra login again");
  });
});

describe("every read of the catalog runs as velkra <domain> <command>", () => {
  test("one per domain: reports, catalog, stock, purchasing, cash, and oversight", async () => {
    const { velkra, api, martaOnA } = await loggedIn();
    const ports = api.ports;
    const category = await createCategory(ports, martaOnA, {
      name: "Salas",
      attributes: [],
      serializedByDefault: false,
    });
    if (!category.ok) throw new Error(category.error.kind);
    const sofa = await createProduct(ports, martaOnA, {
      name: "Sofá 3 puestos",
      brand: "Muebles Andes",
      reference: "S3",
      color: "Gris",
      categoryId: category.category.id,
      attributes: [],
      photo: null,
      serialized: null,
      referencePrice: null,
    });
    if (!sofa.ok) throw new Error(sofa.error.kind);
    await recordSupplier(ports, martaOnA, {
      name: "Muebles Andes",
      phone: "310 555 1234",
      nit: "",
      notes: "",
    });
    await recordExpense(ports, martaOnA, {
      expenseCategoryId: "starting-servicios",
      amount: 85_000,
      description: "Recibo de luz",
      paidWith: "cash",
    });
    const period = { from: "2026-12-01", to: "2026-12-15" };

    const reads = {
      reports: await velkra(
        "reports",
        "period",
        "--store",
        "staging",
        "--from",
        period.from,
        "--to",
        period.to,
        "--json",
      ),
      catalog: await velkra(
        "catalog",
        "list_categories",
        "--store",
        "staging",
        "--json",
      ),
      stock: await velkra("stock", "list", "--store", "staging", "--json"),
      purchasing: await velkra(
        "purchasing",
        "list_suppliers",
        "--store=staging",
        "--json",
      ),
      cash: await velkra(
        "cash",
        "list_expenses",
        "--json",
        "--store",
        "staging",
      ),
      oversight: await velkra(
        "oversight",
        "review_list",
        "--store",
        "staging",
        "--json",
      ),
    };

    for (const [domain, read] of Object.entries(reads))
      expect({ domain, code: read.code, stderr: read.stderr }).toEqual({
        domain,
        code: 0,
        stderr: "",
      });
    // Each read passes the API's answer through: what it answers is core's,
    // as the API's own tests show.
    expect(json(reads.reports.stdout)).toMatchObject({
      report: { period },
    });
    expect(reads.reports.stdout).toContain("85000");
    expect(json(reads.catalog.stdout)).toMatchObject({
      categories: [{ id: category.category.id, name: "Salas" }],
    });
    expect(reads.stock.stdout).toContain(sofa.product.id);
    expect(json(reads.purchasing.stdout)).toMatchObject({
      suppliers: [{ details: { name: "Muebles Andes" } }],
    });
    expect(json(reads.cash.stdout)).toMatchObject({
      expenses: [{ amount: 85_000, description: "Recibo de luz" }],
    });
    // A Product without a Reference Price is flagged for her review.
    expect(json(reads.oversight.stdout)).toMatchObject({
      items: [{ flag: { reason: "ProductWithoutReferencePrice" } }],
    });
  });

  test("fields come from flags as their schema types them, and the answer reads as text without --json", async () => {
    const { velkra, api, martaOnA } = await loggedIn();
    await recordExpense(api.ports, martaOnA, {
      expenseCategoryId: "starting-servicios",
      amount: 85_000,
      description: "Recibo de luz",
      paidWith: "cash",
    });

    const limited = await velkra(
      "oversight",
      "activity_history",
      "--store",
      "staging",
      "--type",
      "ExpenseRecorded",
      "--limit",
      "1",
    );

    expect(limited.code).toBe(0);
    expect(limited.stdout).toContain("entries:\n  - ");
    expect(limited.stdout).toContain("    type: ExpenseRecorded\n");
    expect(limited.stdout).toEndWith("matched: 1\n");
  });

  test("a nullable field reads as its type, or as null", async () => {
    const { velkra } = await loggedIn();

    const created = await velkra(
      "catalog",
      "create_product",
      "--store",
      "staging",
      "--name",
      "Sofá Lisboa gris",
      "--reference-price",
      "1800000",
      "--serialized",
      "true",
      "--category-id",
      "null",
      "--dry-run",
      "--json",
    );

    expect(created.stderr).toBe("");
    expect(json(created.stdout)).toMatchObject({
      dryRun: true,
      events: [
        {
          type: "ProductCreated",
          payload: { details: { categoryId: null }, serialized: true },
        },
        { type: "ReferencePriceSet", payload: { price: 1_800_000 } },
      ],
    });
  });
});

describe("every command names its profile: there is no default Store", () => {
  test("a command without a profile fails and names the available profiles", async () => {
    const { velkra } = await loggedIn();
    await velkra("login", "--store", "production", "--url", API_ORIGIN);

    const without = await velkra("reports", "period", "--from", "2026-12-01");
    const unknown = await velkra("stock", "list", "--store", "prod");

    expect(without.code).toBe(2);
    expect(without.stderr).toBe(
      "velkra: Name the Store's profile with --store <profile>: there is no default Store. Profiles: production, staging.\n",
    );
    expect(without.stdout).toBe("");
    expect(unknown.code).toBe(2);
    expect(unknown.stderr).toBe(
      'velkra: No profile named "prod". Profiles: production, staging.\n',
    );
  });

  test("with no profile yet, it says how to log in", async () => {
    const cli = await computer(await store());

    const without = await cli.velkra("stock", "list");

    expect(without.code).toBe(2);
    expect(without.stderr).toContain(
      "No profiles yet: log in with velkra login --store <profile> --url <api-url>.",
    );
  });
});

describe("--help describes the Store's commands from their schemas", () => {
  test("each command's input, from the schema the API validates", async () => {
    const { velkra } = await loggedIn();

    const history = await velkra(
      "oversight",
      "activity_history",
      "--store",
      "staging",
      "--help",
    );
    const period = await velkra(
      "reports",
      "period",
      "--help",
      "--store",
      "staging",
    );

    expect(history.code).toBe(0);
    expect(history.stdout).toContain(
      "velkra oversight activity_history: Activity History",
    );
    expect(history.stdout).toContain("It only reads: it records nothing.");
    expect(history.stdout).toMatch(
      /--userId <string> +Only what this User recorded, corrected, or authorized\.\n/,
    );
    expect(history.stdout).toMatch(
      /--limit <integer> +The most entries to answer\. Default: 100\. From 1 to 1000\.\n/,
    );
    expect(period.stdout).toMatch(
      /--from <string> +The period's first Bogota date, included\. Required\.\n/,
    );
  });

  test("the Store's commands, by domain, each named as its MCP tool is", async () => {
    const { velkra } = await loggedIn();

    const listing = await velkra("--store", "staging", "--help");
    const domain = await velkra("cash", "--store", "staging", "--help");

    expect(listing.code).toBe(0);
    expect(listing.stdout).toContain("Commands of staging (http://localhost):");
    for (const [domainName, command] of [
      ["reports", "period"],
      ["catalog", "list_products"],
      ["stock", "counting_progress"],
      ["purchasing", "list_supplier_advances"],
      ["cash", "list_expense_categories"],
      ["oversight", "review_list"],
    ] as const) {
      expect(listing.stdout).toContain(`\n${domainName}\n`);
      expect(listing.stdout).toMatch(new RegExp(`\\n  ${command} +`));
    }
    expect(domain.stdout).toContain("\ncash\n");
    expect(domain.stdout).not.toContain("\nreports\n");
  });
});

describe("a refused command exits non-zero with the API's structured refusal", () => {
  test("an invalid field is named, as REST names it", async () => {
    const { velkra } = await loggedIn();

    const refused = await velkra(
      "reports",
      "period",
      "--store",
      "staging",
      "--from",
      "2026-02-31",
      "--to",
      "2026-12-15",
      "--json",
    );
    const unknownField = await velkra(
      "stock",
      "list",
      "--store",
      "staging",
      "--productId",
      "p1",
    );

    expect(refused.code).toBe(1);
    expect(refused.stdout).toBe("");
    expect(json(refused.stderr)).toEqual({
      error: "InputInvalid",
      issues: [{ field: "from", message: "A Bogota date, as 2026-12-15" }],
    });
    expect(unknownField.code).toBe(1);
    expect(json(unknownField.stderr)).toEqual({
      error: "InputInvalid",
      issues: [{ field: "productId", message: "Unknown field" }],
    });
  });
});

describe("an access token lasts an hour, and the session the Agent Connection's 12", () => {
  test("after an hour, the CLI renews its access token on its own", async () => {
    const { velkra, api } = await loggedIn();
    api.clock.advanceMinutes(61);

    const read = await velkra("stock", "list", "--store", "staging", "--json");

    expect(read.code).toBe(0);
    expect(json(read.stdout)).toEqual({ stock: [] });
  });

  test("an ended session tells the person to log in again", async () => {
    const { velkra, api } = await loggedIn();
    api.clock.advanceMinutes(12 * 60);

    const read = await velkra("stock", "list", "--store", "staging");

    expect(read.code).toBe(1);
    expect(read.stdout).toBe("");
    expect(read.stderr).toMatch(/^velkra: connection ended: /);
    expect(read.stderr).toEndWith(
      "\nLog in again: velkra login --store staging\n",
    );
  });

  test("a revoked session tells the person to log in again, and a new login works", async () => {
    const { velkra, api, a } = await loggedIn();
    const { body } = await api.get("/devices", a.deviceSecret);
    const [connection] = body.agentConnections as {
      agentConnectionId: string;
    }[];
    await api.post(
      `/devices/${connection?.agentConnectionId}/revoke`,
      {},
      a.deviceSecret,
    );

    const read = await velkra("stock", "list", "--store", "staging");
    await velkra("login", "--store", "staging");
    const again = await velkra("stock", "list", "--store", "staging");

    expect(read.code).toBe(1);
    expect(read.stderr).toMatch(/^velkra: connection revoked: /);
    expect(read.stderr).toEndWith(
      "\nLog in again: velkra login --store staging\n",
    );
    expect(again.code).toBe(0);
  });

  test("velkra logout forgets the session and revokes its tokens", async () => {
    const { velkra, configDir, api } = await loggedIn();
    const saved = JSON.parse(
      await readFile(join(configDir, "profiles.json"), "utf8"),
    ) as { profiles: { staging: { session: { accessToken: string } } } };

    const logout = await velkra("logout", "--store", "staging");
    const read = await velkra("stock", "list", "--store", "staging");
    const withOldToken = await api.fetch("/api/stock_list", {
      method: "POST",
      headers: {
        authorization: `Bearer ${saved.profiles.staging.session.accessToken}`,
      },
    });

    expect(logout).toEqual({
      code: 0,
      stdout: "Logged out of staging.\n",
      stderr: "",
    });
    expect(read.code).toBe(1);
    expect(read.stderr).toBe(
      "velkra: Not logged in to staging.\nLog in again: velkra login --store staging\n",
    );
    expect(withOldToken.status).toBe(401);
  });
});

/** A logged-in CLI on a Store with three Products without a Reference Price. */
async function withNeveras() {
  const setup = await loggedIn();
  const ids: string[] = [];
  for (const name of ["Nevera 260 L", "Nevera 310 L", "Nevera 420 L"]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one Product at a time, as the phone makes them
    const created = await createProduct(setup.api.ports, setup.martaOnA, {
      name,
      brand: "Frío Andino",
      reference: "",
      color: "",
      categoryId: null,
      attributes: [],
      photo: null,
      serialized: null,
      referencePrice: null,
    });
    if (!created.ok) throw new Error(created.error.kind);
    ids.push(created.product.id);
  }
  return { ...setup, ids };
}

describe("a list write reads its list as JSON from a file or stdin", () => {
  test("--items @<file> sets every Reference Price the file lists in one call", async () => {
    const { velkra, api, configDir, ids } = await withNeveras();
    const sheet = join(configDir, "prices.json");
    await writeFile(
      sheet,
      JSON.stringify(
        ids.map((productId, n) => ({ productId, price: 1_500_000 + n })),
      ),
    );
    const before = (await api.ports.events.all()).length;

    const repriced = await velkra(
      "catalog",
      "set_reference_prices",
      "--store",
      "staging",
      "--items",
      `@${sheet}`,
      "--json",
    );

    expect(repriced.code).toBe(0);
    expect(json(repriced.stdout)).toMatchObject({
      dryRun: false,
      events: ids.map((productId, n) => ({
        type: "ReferencePriceSet",
        payload: { productId, price: 1_500_000 + n },
      })),
    });
    expect(
      (await listProducts(api.ports)).map((p) => Number(p.referencePrice)),
    ).toEqual([1_500_000, 1_500_001, 1_500_002]);
    expect(await api.ports.events.all()).toHaveLength(before + 3);
  });

  test("--items @- reads the list from stdin, and a refused item names its index", async () => {
    const { velkra, pipe, api, ids } = await withNeveras();
    const before = await api.ports.events.all();
    pipe(
      JSON.stringify([
        { productId: ids[0], price: 900_000 },
        { productId: "no-such-product", price: 900_000 },
      ]),
    );

    const refused = await velkra(
      "catalog",
      "set_reference_prices",
      "--store",
      "staging",
      "--items",
      "@-",
    );

    expect(refused.code).toBe(1);
    expect(json(refused.stderr)).toEqual({
      error: "ProductNotFound",
      index: 1,
    });
    expect(await api.ports.events.all()).toEqual(before);
  });

  test("a file that is missing or holds no JSON is a usage mistake; --help says how to give a list", async () => {
    const { velkra, configDir } = await loggedIn();
    const notJson = join(configDir, "prices.txt");
    await writeFile(notJson, "productId,price\n");
    const args = ["catalog", "set_reference_prices", "--store", "staging"];

    const missing = await velkra(...args, "--items", "@no-such-file.json");
    const text = await velkra(...args, "--items", `@${notJson}`);
    const help = await velkra(...args, "--help");

    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain(
      "--items: could not read no-such-file.json",
    );
    expect(text.code).toBe(2);
    expect(text.stderr).toContain(`--items: ${notJson} holds no JSON.`);
    expect(help.stdout).toMatch(
      /--items <object\[\] as JSON> +The list, each item as `catalog_set_reference_price` takes its input/,
    );
    expect(help.stdout).toContain(
      "A list or an object is JSON: inline, read from a file as @<path>, or from stdin as @-.",
    );
  });
});

describe("a write takes --dry-run, generated with the command", () => {
  test("--dry-run records nothing and prints the events a real run then records", async () => {
    const { velkra, api } = await loggedIn();
    const before = await api.ports.events.all();
    const requestId = crypto.randomUUID();
    const args = [
      "catalog",
      "create_category",
      "--store",
      "staging",
      "--name",
      "Neveras",
      "--request-id",
      requestId,
      "--json",
    ];

    const dry = await velkra(...args, "--dry-run");
    const unchanged = await api.ports.events.all();
    const real = await velkra(...args);
    const help = await velkra(
      "catalog",
      "create_category",
      "--store",
      "staging",
      "--help",
    );

    expect(dry.code).toBe(0);
    expect(unchanged).toEqual(before);
    expect(json(dry.stdout)).toMatchObject({
      dryRun: true,
      events: [{ id: requestId, type: "CategoryCreated" }],
    });
    expect(real.code).toBe(0);
    expect(json(real.stdout)).toEqual({ ...json(dry.stdout), dryRun: false });
    expect(await api.ports.events.all()).toHaveLength(before.length + 1);
    expect(help.stdout).toContain("try it first with --dry-run");
    expect(help.stdout).toMatch(/--dry-run +Records nothing/);
  });

  test("a union field, as a payment's source, takes its JSON", async () => {
    const { velkra, api } = await loggedIn();
    const supplier = await velkra(
      "purchasing",
      "record_supplier",
      "--store",
      "staging",
      "--name",
      "Muebles Andinos",
      "--phone",
      "3001234567",
      "--json",
    );
    const { events } = json(supplier.stdout) as { events: { id: string }[] };
    const supplierId = String(events[0]?.id);

    const advance = await velkra(
      "purchasing",
      "record_supplier_payment",
      "--store",
      "staging",
      "--supplier-id",
      supplierId,
      "--amount",
      "500000",
      "--source",
      '{"kind":"register","method":"cash"}',
      "--json",
    );

    expect(advance.code).toBe(0);
    expect(json(advance.stdout)).toMatchObject({
      events: [
        {
          type: "SupplierPaymentRecorded",
          payload: { amount: 500000, source: { kind: "register" } },
        },
      ],
    });
    expect(await api.ports.events.all()).toContainEqual(
      expect.objectContaining({ type: "SupplierPaymentRecorded" }),
    );
  });

  test("a payment method takes cash as a word", async () => {
    const { velkra } = await loggedIn();

    const withdrawal = await velkra(
      "cash",
      "record_owner_withdrawal",
      "--store",
      "staging",
      "--amount",
      "50000",
      "--paid-with",
      "cash",
      "--json",
    );

    expect(withdrawal.code).toBe(0);
    expect(json(withdrawal.stdout)).toMatchObject({
      events: [
        {
          type: "CashMovementRecorded",
          payload: { kind: "ownerWithdrawal", amount: 50000, from: "cash" },
        },
      ],
    });
  });

  test("a refused write exits 1 with core's refusal", async () => {
    const { velkra } = await loggedIn();
    await velkra(
      "catalog",
      "create_category",
      "--store",
      "staging",
      "--name",
      "Neveras",
    );

    const duplicate = await velkra(
      "catalog",
      "create_category",
      "--store",
      "staging",
      "--name",
      "neveras",
      "--dry-run",
    );

    expect(duplicate.code).toBe(1);
    expect(json(duplicate.stderr)).toEqual({ error: "NameTaken" });
  });
});

test("the package npm installs runs on Node as velkra", async () => {
  const dir = await mkdtemp(join(tmpdir(), "velkra-dist-"));
  const bundle = join(dir, "velkra.js");
  const built = spawnSync(
    "bun",
    ["build", "src/main.ts", "--target", "node", "--outfile", bundle],
    { cwd: join(import.meta.dir, ".."), encoding: "utf8" },
  );
  expect(built.status).toBe(0);

  const env = { ...process.env, VELKRA_CONFIG_DIR: dir };
  const usage = spawnSync("node", [bundle], { encoding: "utf8", env });
  const without = spawnSync("node", [bundle, "stock", "list"], {
    encoding: "utf8",
    env,
  });

  expect(
    (await readFile(bundle, "utf8")).startsWith("#!/usr/bin/env node\n"),
  ).toBe(true);
  expect(usage.status).toBe(0);
  expect(usage.stdout).toContain("velkra login --store <profile>");
  expect(without.status).toBe(2);
  expect(without.stderr).toContain("there is no default Store");
}, 30_000);
