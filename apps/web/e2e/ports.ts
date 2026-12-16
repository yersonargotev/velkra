/**
 * The e2e servers' ports. CI uses the fixed defaults; locally a leased verify
 * slot sets them, so e2e runs in several worktrees don't collide (see
 * `.claude/skills/verify-velkra/scripts/verify-slot`).
 */
const port = (name: string, fallback: number) =>
  Number(process.env[name] ?? fallback);

export const appPort = port("VELKRA_E2E_APP_PORT", 4173);
export const apiPort = port("VELKRA_E2E_API_PORT", 3173);
export const syncPort = port("VELKRA_E2E_SYNC_PORT", 8173);
export const appUrl = `http://localhost:${appPort}`;
