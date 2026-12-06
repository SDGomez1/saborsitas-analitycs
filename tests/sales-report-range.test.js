import test from "node:test";
import assert from "node:assert/strict";
import {
  isLongSalesRange,
  needsHistoricalReport,
} from "../lib/sales-report-range.mjs";

const lastDay = "2024-03-30";

test("recent queries use 90 inclusive days ending on the business's latest sale", () => {
  const recent = { from: "2024-01-01", to: lastDay };
  assert.equal(isLongSalesRange(recent), false);
  assert.equal(needsHistoricalReport(recent, lastDay, false), false);
  assert.equal(
    needsHistoricalReport(
      { from: "2023-12-31", to: "2023-12-31" },
      lastDay,
      false,
    ),
    true,
  );
  assert.equal(isLongSalesRange({ from: "2023-12-31", to: lastDay }), true);
});

test("both equal-length comparison periods must fit inside the recent window", () => {
  assert.equal(
    needsHistoricalReport({ from: "2024-02-15", to: lastDay }, lastDay, true),
    false,
  );
  assert.equal(
    needsHistoricalReport({ from: "2024-02-14", to: lastDay }, lastDay, true),
    true,
  );
  assert.equal(
    needsHistoricalReport({ from: "2024-02-14", to: lastDay }, lastDay, false),
    false,
  );
});

test("multi-year ranges route to the action before computing comparison dates", () => {
  assert.equal(
    needsHistoricalReport({ from: "2000-01-01", to: lastDay }, lastDay, true),
    true,
  );
  assert.equal(needsHistoricalReport({ from: "", to: "" }, "", true), false);
});
