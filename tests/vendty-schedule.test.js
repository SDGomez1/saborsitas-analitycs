import test from "node:test";
import assert from "node:assert/strict";
import {
  nextScheduledRun,
  mergeRanges,
  coverageGaps,
  scheduleSettings,
  manualReportEnd,
  reportRange,
  validateRange,
} from "../lib/vendty-schedule.mjs";

test("manual reports unlock today at 22:00 Colombia and reset at local midnight", () => {
  for (const [time, latestDate, todayAllowed] of [
    ["2026-12-10T21:59:59.999-05:00", "2026-12-09", false],
    ["2026-12-10T22:00:00-05:00", "2026-12-10", true],
    ["2026-12-10T23:59:59.999-05:00", "2026-12-10", true],
    ["2026-12-11T00:00:00-05:00", "2026-12-10", false],
    ["2027-01-01T00:00:00-05:00", "2026-12-31", false],
  ]) {
    const now = Date.parse(time);
    const today = time.slice(0, 10);
    assert.equal(manualReportEnd(now), latestDate);
    const validateToday = () =>
      validateRange(today, today, now, { manual: true });
    if (todayAllowed)
      assert.deepEqual(validateToday(), { from: today, to: today });
    else assert.throws(validateToday);
    assert.throws(() => validateRange(today, today, now));
    assert.ok(reportRange(3, now).to < today);
  }
});

test("manual reports still reject future dates, invalid dates, reversed ranges and more than 31 days", () => {
  const now = Date.parse("2026-12-10T22:00:00-05:00");
  assert.deepEqual(
    validateRange("2026-11-10", "2026-12-10", now, { manual: true }),
    { from: "2026-11-10", to: "2026-12-10" },
  );
  for (const [from, to] of [
    ["2026-12-11", "2026-12-11"],
    ["2026-12-10", "2026-12-09"],
    ["2026-11-09", "2026-12-10"],
    ["2026-02-30", "2026-03-01"],
    ["", "2026-12-10"],
  ])
    assert.throws(() => validateRange(from, to, now, { manual: true }));
});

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
