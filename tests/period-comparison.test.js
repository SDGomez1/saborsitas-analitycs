import test from "node:test";
import assert from "node:assert/strict";
import {
  previousPeriod,
  dailySeries,
  comparisonReady,
  metricValue,
  relativeChange,
} from "../lib/period-comparison.mjs";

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

test("metrics preserve money precision, weighted ticket averages and fractional units", () => {
  assert.equal(
    metricValue({ gross: "90071992547409930", count: 3 }, "average"),
    30023997515803310n,
  );
  assert.equal(metricValue({ gross: "0", count: 0 }, "average"), null);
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
  data.confirmedRanges[0].to = "2026-12-03";
  assert.equal(comparisonReady(data, "2026-12-05"), true);
  assert.equal(comparisonReady(data, "2026-12-03"), false);
  assert.equal(dailySeries(data, "count", "2026-12-02")[2].value, null);
  assert.equal(dailySeries(data, "count", "2026-12-02")[1].partial, true);
  assert.deepEqual(dailySeries({ ...data, error: "Too large" }, "count"), []);
});
