// @ts-check
// Architecture guardrails from ADR 0003 (domain-first hexagonal architecture).
// Dependencies point inward: apps -> db -> core, apps -> ui. A domain's
// internals are reachable only through its public interface (an index file).

/** npm modules that would tie core to a framework, the ORM, or the database. */
const FRAMEWORKS_AND_STORAGE =
  "(^|node_modules/)(react|react-dom|drizzle-orm|drizzle-kit|libsql|@libsql/[^/]+|@tursodatabase/[^/]+)(/|$)";

/** A core module's public interface, or a web slice's public entry. */
const CORE_ENTRY = "^packages/core/src/[^/]+/index\\.ts$";
const SLICE_ENTRY = "^apps/web/src/features/[^/]+/[^/]+/index\\.tsx?$";

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    // --- Dependencies point inward ------------------------------------------
    {
      name: "core-is-pure",
      comment:
        "core holds the domains as pure TypeScript: no React, Drizzle, or Turso.",
      severity: "error",
      from: { path: "^packages/core/" },
      to: { path: FRAMEWORKS_AND_STORAGE },
    },
    {
      name: "core-depends-on-nothing-outward",
      comment:
        "core is the center: it never imports adapters, the design system, or apps.",
      severity: "error",
      from: { path: "^packages/core/" },
      to: { path: "^(apps/|packages/(db|ui)/|@velkra/(db|ui)(/|$))" },
    },
    {
      name: "ui-has-no-domain",
      comment: "ui is a design system with no domain logic or storage.",
      severity: "error",
      from: { path: "^packages/ui/" },
      to: { path: "^(apps/|packages/(core|db)/|@velkra/(core|db)(/|$))" },
    },
    {
      name: "db-is-an-adapter",
      comment:
        "db adapts core to Turso; it never imports the design system or apps.",
      severity: "error",
      from: { path: "^packages/db/" },
      to: { path: "^(apps/|packages/ui/|@velkra/ui(/|$))" },
    },
    {
      name: "server-has-no-ui",
      comment: "The API never imports the web app or the design system.",
      severity: "error",
      from: { path: "^apps/server/" },
      to: { path: "^(apps/web/|packages/ui/|@velkra/ui(/|$))" },
    },
    {
      name: "web-uses-server-types-only",
      comment:
        "The web app may import the API's types (Hono's typed client), never its runtime code.",
      severity: "error",
      from: { path: "^apps/web/" },
      to: { path: "^apps/server/", dependencyTypesNot: ["type-only"] },
    },
    {
      name: "features-never-import-routes",
      comment: "Routes compose features, never the other way around.",
      severity: "error",
      from: { path: "^apps/web/src/features/" },
      to: { path: "^apps/web/src/routes/" },
    },
    {
      name: "adapters-never-import-features",
      comment:
        "Device-side adapters serve features and routes; they never depend on them.",
      severity: "error",
      from: { path: "^apps/web/src/adapters/" },
      to: { path: "^apps/web/src/(features|routes)/" },
    },
    {
      name: "workspaces-meet-through-packages",
      comment:
        "A workspace reaches another only through its package name, never a relative path.",
      severity: "error",
      from: { path: "^(apps|packages)/([^/]+)/" },
      to: {
        path: "^(apps|packages)/",
        pathNot: "^$1/$2/",
        dependencyTypes: ["local"],
      },
    },

    // --- Domains keep their internals private --------------------------------
    {
      name: "core-domain-internals",
      comment:
        "A core domain reaches another domain only through its index.ts.",
      severity: "error",
      from: { path: "^packages/core/src/([^/]+)/" },
      to: {
        path: "^packages/core/src/[^/]+/",
        pathNot: ["^packages/core/src/$1/", CORE_ENTRY],
      },
    },
    {
      name: "core-internals-from-outside",
      comment:
        "Code outside core (tests included) uses a core domain only through its index.ts.",
      severity: "error",
      from: { pathNot: "^packages/core/src/" },
      to: { path: "^packages/core/src/", pathNot: CORE_ENTRY },
    },
    {
      name: "feature-domain-internals",
      comment:
        "A web feature domain reaches another domain's slices only through their index file.",
      severity: "error",
      from: { path: "^apps/web/src/features/([^/]+)/" },
      to: {
        path: "^apps/web/src/features/",
        pathNot: ["^apps/web/src/features/$1/", SLICE_ENTRY],
      },
    },
    {
      name: "feature-internals-from-outside",
      comment:
        "Routes and other web code use a slice only through its index file.",
      severity: "error",
      from: { path: "^apps/web/src/", pathNot: "^apps/web/src/features/" },
      to: { path: "^apps/web/src/features/", pathNot: SLICE_ENTRY },
    },

    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true, viaOnly: { dependencyTypesNot: ["type-only"] } },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(^|/)(node_modules|dist|dev-dist|\\.cloudflare)/" },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      extensions: [".ts", ".tsx", ".js", ".jsx", ".json"],
      conditionNames: ["import", "require", "node", "default", "types"],
    },
  },
};
