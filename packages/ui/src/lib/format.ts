const pesos = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});

/** An amount of whole Colombian pesos, as in "$ 85.000". */
export function formatPesos(amount: number) {
  return pesos.format(amount);
}

/** Digits grouped by thousands, as in "85.000", for money being typed. */
export function formatDigits(digits: string) {
  return digits ? Number(digits).toLocaleString("es-CO") : "";
}

const bogotaTime = new Intl.DateTimeFormat("es-CO", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Bogota",
});

/** The time of day in the Store's time zone, America/Bogota. */
export function formatBogotaTime(date: Date) {
  return bogotaTime.format(date);
}
