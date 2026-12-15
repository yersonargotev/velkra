import { createCollection } from "@tanstack/react-db";

import {
  type Expense,
  expenseFromEvent,
  listExpenses,
} from "@velkra/core/cash";

import { deviceEvents } from "./device-ports";

/**
 * Every Expense, read reactively from Turso's local database. Business Events
 * are insert-only, so the collection only ever inserts.
 */
export const expensesCollection = createCollection<Expense, string>({
  id: "expenses",
  getKey: (expense) => expense.id,
  sync: {
    sync: ({ begin, write, commit, markReady, fail }) => {
      const seen = new Set<string>();
      const insert = (expenses: Expense[]) => {
        const fresh = expenses.filter((expense) => !seen.has(expense.id));
        if (fresh.length === 0) return;
        begin();
        for (const expense of fresh) {
          seen.add(expense.id);
          write({ type: "insert", value: expense });
        }
        // The receipt only says when the rows become visible; nothing waits on it.
        void commit();
      };

      const unsubscribe = deviceEvents.subscribe((event) => {
        const expense = expenseFromEvent(event);
        if (expense) insert([expense]);
      });
      void (async () => {
        try {
          insert(await listExpenses({ events: deviceEvents }));
          markReady();
        } catch (error) {
          fail(error);
        }
      })();

      return unsubscribe;
    },
  },
});
