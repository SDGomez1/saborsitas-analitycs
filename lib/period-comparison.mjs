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
    return count ? divideRounded(BigInt(row.gross ?? 0), BigInt(count)) : 0n;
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

export function weekdaySales(data, today = businessDay()) {
  const rows = Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    total: null,
    reportedDays: 0,
    missingDays: 0,
    partial: false,
  }));
  for (const day of dailySeries(data, "net", today)) {
    const weekday = (new Date(`${day.day}T12:00:00Z`).getUTCDay() + 6) % 7;
    const row = rows[weekday];
    if (day.value === null) row.missingDays++;
    else {
      row.total = (row.total ?? 0n) + day.value;
      row.reportedDays++;
      row.partial ||= day.partial;
    }
  }
  return rows;
}

export function groupedComparison(
  current,
  previous,
  metric,
  interval = "day",
  today = businessDay(),
) {
  if (!["day", "week", "month"].includes(interval))
    throw Error("Intervalo inválido.");
  const currentDays = dailySeries(current, "count", today);
  const previousDays = dailySeries(previous, "count", today);
  const groups = [];
  for (let index = 0; index < currentDays.length; index++) {
    const day = currentDays[index].day;
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    const key =
      interval === "month"
        ? day.slice(0, 7)
        : interval === "week"
          ? addDays(day, -((weekday + 6) % 7))
          : day;
    const last = groups.at(-1);
    if (last?.key === key) last.end = index;
    else groups.push({ key, start: index, end: index });
  }
  function aggregate(data, days, start, end) {
    const known = days.slice(start, end + 1);
    const missingDays =
      end - start + 1 - known.filter((row) => row.value !== null).length;
    if (missingDays) return { value: null, missingDays };
    const rows = data.daily.slice(start, end + 1);
    if (metric === "average") {
      const count = rows.reduce(
        (sum, row) => sum + BigInt(row.invoiceCount ?? row.count ?? 0),
        0n,
      );
      const gross = rows.reduce((sum, row) => sum + BigInt(row.gross ?? 0), 0n);
      return { value: count ? divideRounded(gross, count) : 0n, missingDays };
    }
    return {
      value: rows.reduce((sum, row) => sum + metricValue(row, metric), 0n),
      missingDays,
    };
  }
  return groups.map(({ start, end }) => {
    const actual = aggregate(current, currentDays, start, end);
    const prior = aggregate(previous, previousDays, start, end);
    return {
      day: currentDays[start].day,
      endDay: currentDays[end].day,
      previousDay: previousDays[start]?.day ?? null,
      previousEndDay: previousDays[end]?.day ?? null,
      currentValue: actual.value,
      previousValue: prior.value,
      partial: currentDays
        .slice(start, end + 1)
        .some((row) => row.day >= today),
      missingDays: actual.missingDays,
      previousMissingDays: prior.missingDays,
    };
  });
}
