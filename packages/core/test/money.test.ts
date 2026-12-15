import { describe, expect, test } from "bun:test";

import { isPesos } from "../src/money";

describe("an amount of money in Colombian pesos", () => {
  test("is a whole number of pesos", () => {
    expect(isPesos(125_000)).toBe(true);
    expect(isPesos(0)).toBe(true);
  });

  test("may be negative, as a Cash Discrepancy can be", () => {
    expect(isPesos(-5_000)).toBe(true);
  });

  test("never has a fraction of a peso", () => {
    expect(isPesos(1_250.5)).toBe(false);
  });

  test("stays within exact integer arithmetic", () => {
    expect(isPesos(2 ** 53)).toBe(false);
  });

  test("is never text or a non-number", () => {
    expect(isPesos("125000")).toBe(false);
    expect(isPesos(Number.NaN)).toBe(false);
  });
});
