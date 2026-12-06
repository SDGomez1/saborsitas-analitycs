import test from "node:test";
import assert from "node:assert/strict";
import {
  previousPeriod,
  dailySeries,
  comparisonReady,
  metricValue,
  relativeChange,
  groupedComparison,
  weekdaySales,
} from "../lib/period-comparison.mjs";

test("weekday sales sum exact net amounts and distinguish empty, missing and partial dates", () => {
  const data = {
    daily: [
      { day: "2026-11-30", net: "90071992547409930", count: 1 },
      { day: "2026-12-01", net: "0", count: 0 },
      { day: "2026-12-02", net: "0", count: 0 },
      { day: "2026-12-06", net: "-100", count: 1 },
      { day: "2026-12-07", net: "200", count: 1 },
    ],
    observedDays: ["2026-11-30", "2026-12-06", "2026-12-07"],
    confirmedRanges: [{ from: "2026-12-01", to: "2026-12-01" }],
  };
  const rows = weekdaySales(data, "2026-12-07");
  assert.equal(rows.length, 7);
  assert.deepEqual(rows[0], {
    weekday: 0,
    total: 90071992547410130n,
    reportedDays: 2,
    missingDays: 0,
    partial: true,
  });
  assert.equal(rows[1].total, 0n);
  assert.equal(rows[1].reportedDays, 1);
  assert.equal(rows[2].total, null);
  assert.equal(rows[2].missingDays, 1);
  assert.equal(rows[3].total, null);
  assert.equal(rows[3].missingDays, 0);
  assert.equal(rows[6].total, -100n);
});

test("comparison uses an immediately preceding equal-length inclusive period across leap days", () => {
  assert.deepEqual(previousPeriod("2024-03-01", "2024-03-07"), {
    from: "2024-02-23",
    to: "2024-02-29",
    days: 7,
  });
  assert.deepEqual(previousPeriod("2026-01-01", "2026-01-01"), {
    from: "2025-12-31",
    to: "2025-12-31",
    days: 1,
  });
  assert.throws(() => previousPeriod("2026-12-04", "2026-12-03"));
});

const periodData = (days, extra = {}) => ({
  daily: days.map(([day, count, gross]) => ({
    day,
    count,
    gross: String(gross),
    net: String(gross),
    quantity: count / 4,
  })),
  observedDays: days.map(([day]) => day),
  ...extra,
});

test("weekly buckets use calendar boundaries and compare equal relative spans", () => {
  const current = periodData([
    ["2026-11-29", 1, 100],
    ["2026-11-30", 2, 600],
    ["2026-12-01", 1, 100],
    ["2026-12-02", 0, 0],
  ]);
  const previous = periodData([
    ["2026-11-25", 1, 50],
    ["2026-11-26", 1, 100],
    ["2026-11-27", 3, 900],
    ["2026-11-28", 0, 0],
  ]);
  const rows = groupedComparison(
    current,
    previous,
    "average",
    "week",
    "2026-12-05",
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    day: "2026-11-29",
    endDay: "2026-11-29",
    previousDay: "2026-11-25",
    previousEndDay: "2026-11-25",
    currentValue: 100n,
    previousValue: 50n,
    partial: false,
    missingDays: 0,
    previousMissingDays: 0,
  });
  assert.equal(rows[1].day, "2026-11-30");
  assert.equal(rows[1].endDay, "2026-12-02");
  assert.equal(rows[1].previousDay, "2026-11-26");
  assert.equal(rows[1].previousEndDay, "2026-11-28");
  assert.equal(rows[1].currentValue, 233n);
  assert.equal(rows[1].previousValue, 250n);
  assert.equal(rows[1].missingDays, 0);
});

test("monthly totals retain exact money, zero days and fractional quantities", () => {
  const data = periodData(
    [
      ["2026-11-30", 1, "90071992547409930"],
      ["2026-12-01", 1, 200],
      ["2026-12-02", 0, 0],
    ],
    {
      observedDays: ["2026-11-30", "2026-12-01"],
      confirmedRanges: [{ from: "2026-12-02", to: "2026-12-02" }],
    },
  );
  const rows = groupedComparison(data, undefined, "net", "month", "2026-12-05");
  assert.equal(rows[0].currentValue, 90071992547409930n);
  assert.equal(rows[1].currentValue, 200n);
  assert.equal(rows[1].previousValue, null);
  assert.equal(rows[1].previousMissingDays, 2);
  assert.equal(rows[1].previousDay, null);
  assert.equal(
    groupedComparison(data, undefined, "quantity", "month", "2026-12-05")[1]
      .currentValue,
    250000n,
  );
  assert.equal(
    groupedComparison(data, undefined, "average", "month", "2026-12-05")[1]
      .currentValue,
    200n,
  );
});

test("grouping exposes incomplete, future and unavailable buckets without partial totals", () => {
  const current = periodData(
    [
      ["2026-12-01", 1, 100],
      ["2026-12-02", 0, 0],
      ["2026-12-03", 0, 0],
    ],
    { observedDays: ["2026-12-01"] },
  );
  const previous = periodData([["2026-11-28", 1, 100]]);
  const [row] = groupedComparison(
    current,
    previous,
    "net",
    "month",
    "2026-12-02",
  );
  assert.equal(row.currentValue, null);
  assert.equal(row.previousValue, null);
  assert.equal(row.missingDays, 2);
  assert.equal(row.previousMissingDays, 2);
  assert.equal(row.partial, true);
  assert.deepEqual(
    groupedComparison(
      { ...current, error: "Limited" },
      previous,
      "net",
      "month",
    ),
    [],
  );
  assert.throws(() => groupedComparison(current, previous, "net", "year"));
});

test("metrics preserve money precision, weighted ticket averages and fractional units", () => {
  assert.equal(
    metricValue({ gross: "90071992547409930", count: 3 }, "average"),
    30023997515803310n,
  );
  assert.equal(metricValue({ gross: "0", count: 0 }, "average"), 0n);
  assert.equal(metricValue({ quantity: 0.125 }, "quantity"), 125000n);
  assert.equal(relativeChange(150n, 100n), 0.5);
  assert.equal(relativeChange(-50n, -100n), 0.5);
  assert.equal(relativeChange(1n, 0n), null);
  assert.equal(relativeChange(0n, 0n), 0);
  assert.equal(relativeChange(null, 1n), null);
});

test("missing days stay gaps while confirmed empty days and filtered observed days can be zero", () => {
  const data = {
    daily: [
      { day: "2026-12-01", count: 0, net: "0" },
      { day: "2026-12-02", count: 0, net: "0" },
      { day: "2026-12-03", count: 0, net: "0" },
    ],
    observedDays: ["2026-12-01"],
    confirmedRanges: [{ from: "2026-12-02", to: "2026-12-02" }],
  };
  assert.deepEqual(
    dailySeries(data, "net", "2026-12-05").map((row) => row.value),
    [0n, 0n, null],
  );
  assert.equal(comparisonReady(data, "2026-12-05"), false);
  assert.deepEqual(
    dailySeries(data, "average", "2026-12-05").map((row) => row.value),
    [0n, 0n, null],
  );
  assert.deepEqual(
    groupedComparison(data, undefined, "average", "day", "2026-12-05").map(
      (row) => row.currentValue,
    ),
    [0n, 0n, null],
  );
  data.confirmedRanges[0].to = "2026-12-03";
  assert.equal(
    groupedComparison(data, undefined, "average", "month", "2026-12-05")[0]
      .currentValue,
    0n,
  );
  assert.equal(comparisonReady(data, "2026-12-05"), true);
  assert.equal(comparisonReady(data, "2026-12-03"), false);
  assert.equal(dailySeries(data, "count", "2026-12-02")[2].value, null);
  assert.equal(dailySeries(data, "count", "2026-12-02")[1].partial, true);
  assert.deepEqual(dailySeries({ ...data, error: "Too large" }, "count"), []);
});
