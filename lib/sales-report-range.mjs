import { previousPeriod } from "./period-comparison.mjs";
import { addDays } from "./vendty-schedule.mjs";

export function isLongSalesRange({ from, to }) {
  return Boolean(from && to && from < addDays(to, -89));
}

export function needsHistoricalReport(range, lastDay, compare) {
  if (!range.from || !range.to || !lastDay) return false;
  const cutoff = addDays(lastDay, -89);
  return (
    isLongSalesRange(range) ||
    range.from < cutoff ||
    (compare && previousPeriod(range.from, range.to).from < cutoff)
  );
}
