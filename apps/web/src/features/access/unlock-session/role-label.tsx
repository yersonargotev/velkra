import type { Role } from "@velkra/core/events";

const LABELS: Record<Role, string> = {
  administrator: "Administrador",
  seller: "Vendedor",
};

/** How a role reads on screen. */
export function RoleLabel({ role }: { role: Role }) {
  return LABELS[role];
}
