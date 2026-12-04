import test from "node:test";
import assert from "node:assert/strict";
import {
  nextScheduledRun,
  mergeRanges,
  coverageGaps,
  scheduleSettings,
} from "../lib/vendty-schedule.mjs";

test("schedule boundaries respect Colombia minutes, weekdays, and anchored intervals", () => {
  const daily = { hourLocal: 6, minuteLocal: 35, lookbackDays: 3 };
  assert.equal(
    nextScheduledRun(daily, Date.parse("2026-12-04T11:34:59Z")),
    Date.parse("2026-12-04T11:35:00Z"),
  );
  assert.equal(
    nextScheduledRun(daily, Date.parse("2026-12-04T11:35:00Z")),
    Date.parse("2026-12-05T11:35:00Z"),
  );
  assert.equal(
    nextScheduledRun(
      { ...daily, scheduleKind: "weekly", weekday: 1, lookbackDays: 14 },
      Date.parse("2026-12-04T11:35:00Z"),
    ),
    Date.parse("2026-12-07T11:35:00Z"),
  );
  const interval = { ...daily, scheduleKind: "interval", intervalHours: 6 };
  assert.equal(
    nextScheduledRun(interval, Date.parse("2026-12-04T03:00:00Z")),
    Date.parse("2026-12-04T05:35:00Z"),
  );
  assert.throws(() =>
    scheduleSettings({ ...daily, scheduleKind: "weekly", lookbackDays: 6 }),
  );
  assert.throws(() => scheduleSettings({ ...daily, minuteLocal: 60 }));
});

test("coverage merges adjacent reports and preserves holes despite later published dates", () => {
  const ranges = mergeRanges([
    { from: "2026-11-04", to: "2026-11-05" },
    { from: "2026-11-01", to: "2026-11-02" },
    { from: "2026-11-02", to: "2026-11-02" },
  ]);
  assert.deepEqual(ranges, [
    { from: "2026-11-01", to: "2026-11-02" },
    { from: "2026-11-04", to: "2026-11-05" },
  ]);
  assert.deepEqual(coverageGaps("2026-11-01", "2026-11-07", ranges), [
    { from: "2026-11-03", to: "2026-11-03" },
    { from: "2026-11-06", to: "2026-11-07" },
  ]);
  assert.deepEqual(
    coverageGaps(
      "2026-11-01",
      "2026-11-05",
      mergeRanges([...ranges, { from: "2026-11-03", to: "2026-11-03" }]),
    ),
    [],
  );
});
