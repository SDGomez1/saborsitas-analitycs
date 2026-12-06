import { addDays, businessDay } from "./vendty-schedule.mjs";
import { divideRounded, scaledDecimal } from "./analytics.mjs";

export function previousPeriod(from, to) {
  const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
  if (!Number.isInteger(days) || days < 1 || days > 3660)
    throw Error("Período inválido.");
  return { from: addDays(from, -days), to: addDays(from, -1), days };
}

export function metricValue(row, metric) {
  const count = row.invoiceCount ?? row.count ?? 0;
  if (metric === "count") return BigInt(count);
  if (metric === "quantity") return scaledDecimal(row.quantity ?? 0);
  if (metric === "average")
    return count ? divideRounded(BigInt(row.gross ?? 0), BigInt(count)) : null;
  return BigInt(row[metric] ?? 0);
}

export function relativeChange(current, previous) {
  if (current === null || previous === null) return null;
  if (previous === 0n) return current === 0n ? 0 : null;
  return (
    Number(
      ((current - previous) * 10000n) / (previous < 0n ? -previous : previous),
    ) / 10000
  );
}

export function dailySeries(data, metric, today = businessDay()) {
  if (!data || data.error) return [];
  const observed = new Set(
    data.observedDays ??
      data.daily
        .filter((row) => (row.invoiceCount ?? row.count) > 0)
        .map((row) => row.day),
  );
  const ranges = data.confirmedRanges ?? [];
  return data.daily.map((row) => ({
    day: row.day,
    partial: row.day === today,
    value:
      row.day > today ||
      (!observed.has(row.day) &&
        !ranges.some((range) => range.from <= row.day && range.to >= row.day))
        ? null
        : metricValue(row, metric),
  }));
}

export function comparisonReady(data, today = businessDay()) {
  const series = dailySeries(data, "count", today);
  return (
    series.length > 0 &&
    series.every((row) => row.value !== null && !row.partial)
  );
}
