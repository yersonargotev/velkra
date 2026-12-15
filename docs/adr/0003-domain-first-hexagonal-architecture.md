# Domain-first hexagonal architecture with vertical slices, enforced in CI

Code is organized by domain, using the names in GLOSSARY.md (sales, layaways, cash, daily-close, catalog, stock, purchasing, customers, access, oversight, reports, opening-state). It is never organized by technical layer.

`packages/core` holds the domains as pure TypeScript with no React, Drizzle, or Turso. Each domain exposes a small public interface of commands and queries, and everything else is private. It defines only three ports: EventStore, Clock, and IdGenerator. Adapters live in `packages/db` and in each app.

Apps are thin and also organized by domain. In `apps/web`, each use case is a vertical slice (screen, form, hook) under `features/<domain>/<use-case>`, and routes only compose features. In `apps/server`, each folder is one capability.

Dependencies point inward. A slice never imports another domain's internals. dependency-cruiser fails CI on any violation.

We deliberately avoid repositories per entity, single-line use-case classes, and speculative interfaces. Ports exist only where a real alternative implementation exists, for example in-memory storage in tests or a fixed clock.
