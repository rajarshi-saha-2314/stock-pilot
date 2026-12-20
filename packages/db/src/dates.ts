// Simulated dates are plain "YYYY-MM-DD" strings. Working in UTC keeps time zones out of it.

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The Monday of the week that contains the date. Budget weeks run Monday to Sunday. */
export function startOfWeek(date: string): string {
  const sundayBased = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((sundayBased + 6) % 7));
}
