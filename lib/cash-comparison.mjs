import { datesBetween } from "./transactions-model.js";

export function cashDays(closures, from, to) {
  const days = new Map(datesBetween(from, to).map((day) => [day, []]));
  for (const row of closures) {
    const pending =
      row.reportedCents === 0 && row.closedAt.endsWith(" 00:00:00");
    days.get(row.closedAt.slice(0, 10))?.push({
      ...row,
      difference: pending ? null : row.reportedCents - row.expectedCents,
    });
  }
  return [...days].reverse().map(([day, shifts]) => {
    const sum = (key) => shifts.reduce((total, row) => total + row[key], 0);
    const complete =
      shifts.length && shifts.every((row) => row.difference !== null);
    return {
      day,
      shifts,
      salesCents: shifts.length ? sum("salesCents") : null,
      openingCents: shifts.length ? sum("openingCents") : null,
      expectedCents: shifts.length ? sum("expectedCents") : null,
      reportedCents: complete ? sum("reportedCents") : null,
      difference: complete ? sum("difference") : null,
    };
  });
}
