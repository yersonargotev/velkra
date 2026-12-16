import { createCollection } from "@tanstack/react-db";

import { type Expense, listExpenses } from "@velkra/core/cash";

import { deviceEvents } from "./device-ports";

/**
 * Every Expense, read reactively from Turso's local database: those recorded
 * here and those other Devices synced in. Business Events are insert-only, so
 * the collection only ever inserts.
 */
export const expensesCollection = createCollection<Expense, string>({
  id: "expenses",
  getKey: (expense) => expense.id,
  sync: {
    sync: ({ begin, write, commit, markReady, fail }) => {
      const seen = new Set<string>();
      const insertNew = async () => {
        const fresh = (await listExpenses({ events: deviceEvents })).filter(
          (expense) => !seen.has(expense.id),
        );
        if (fresh.length === 0) return;
        begin();
        for (const expense of fresh) {
          seen.add(expense.id);
          write({ type: "insert", value: expense });
        }
        // The receipt only says when the rows become visible; nothing waits on it.
        void commit();
      };

      // Reads run one after another, so two never insert the same Expense.
      let reading = Promise.resolve();
      const read = () => {
        // A failed read does not stop the next one.
        reading = reading.then(insertNew, insertNew);
        return reading;
      };

      const unsubscribe = deviceEvents.subscribe(() => {
        read().catch((error: unknown) =>
          console.warn("Expenses not read", error),
        );
      });
      read().then(markReady, fail);

      return unsubscribe;
    },
  },
});
