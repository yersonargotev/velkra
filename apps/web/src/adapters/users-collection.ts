import { useLiveQuery } from "@tanstack/react-db";

import { listUsers } from "@velkra/core/access";

import { deviceEvents } from "./device-ports";
import { listedCollection } from "./event-collection";

/**
 * Every User this Device knows: a new User appears, and a removed one leaves,
 * once the Device syncs the event. A changed PIN changes no listed field.
 */
export const usersCollection = listedCollection("users", () =>
  listUsers({ events: deviceEvents }),
);

/** Names a User by id, as "un usuario quitado" once removed. */
export function useUserName() {
  const { data: users } = useLiveQuery((q) =>
    q.from({ user: usersCollection }),
  );
  const names = new Map(users.map((user) => [user.id, user.name]));
  return (userId: string) => names.get(userId) ?? "un usuario quitado";
}
