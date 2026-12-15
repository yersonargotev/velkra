/**
 * An amount of money in whole Colombian pesos. Money never has decimals and
 * never goes through floating-point arithmetic.
 */
export type Pesos = number & { readonly __brand: "Pesos" };

/** Whether `value` is a whole number of pesos that integer arithmetic represents exactly. */
export function isPesos(value: unknown): value is Pesos {
  return Number.isSafeInteger(value);
}
