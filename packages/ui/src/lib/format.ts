const pesos = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});

/** An amount of whole Colombian pesos, as in "$ 85.000". */
export function formatPesos(amount: number) {
  return pesos.format(amount);
}

/** A whole number with its sign, as in "+2" or "-1". */
export function formatSigned(n: number) {
  return n > 0 ? `+${n}` : String(n);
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

const bogotaDate = new Intl.DateTimeFormat("es-CO", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Bogota",
});

/** A date in America/Bogota, as in "15/12/2026". */
export function formatBogotaDate(date: Date) {
  return bogotaDate.format(date);
}

/** A calendar date stored as "2027-01-15", as in "15/01/2027". */
export function formatCalendarDate(date: string) {
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

const bogotaDateTime = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Bogota",
});

/** A day and time in America/Bogota, as in "15 dic, 3:41 p. m.". */
export function formatBogotaDateTime(date: Date) {
  return bogotaDateTime.format(date);
}
