import test from "node:test";
import assert from "node:assert/strict";
import { sortProductRows } from "../lib/product-sort.mjs";

test("money sorts exactly in both directions without changing rows or Pareto values", () => {
  const rows = [
    { code: "a", net: "9007199254740993", cumulative: 0.8 },
    { code: "b", net: "9007199254740992", cumulative: 1 },
    { code: "c", net: "-1", cumulative: 0.9 },
  ];
  assert.deepEqual(
    sortProductRows(rows, { key: "net", direction: "asc" }).map(
      (row) => row.code,
    ),
    ["c", "b", "a"],
  );
  assert.deepEqual(
    sortProductRows(rows, { key: "net", direction: "desc" }),
    rows,
  );
  assert.equal(rows[0].cumulative, 0.8);
  assert.equal(rows[0].code, "a");
});

test("fractional units, counts, names and percentages use their own value types", () => {
  const rows = [
    {
      code: "a",
      name: "Producto 10",
      quantity: 0.25,
      invoiceCount: 2,
      share: 0.1,
    },
    {
      code: "b",
      name: "Producto 2",
      quantity: 0.5,
      invoiceCount: 1,
      share: 0.8,
    },
  ];
  for (const key of ["name", "invoiceCount"])
    assert.equal(sortProductRows(rows, { key, direction: "asc" })[0].code, "b");
  for (const key of ["quantity", "share"])
    assert.equal(
      sortProductRows(rows, { key, direction: "desc" })[0].code,
      "b",
    );
});

test("margin compares exact ratios and leaves unavailable margins last in both directions", () => {
  const rows = [
    { code: "a", net: "9007199254740993", profit: "9007199254740992" },
    { code: "b", net: "9007199254740992", profit: "9007199254740991" },
    { code: "c", net: "0", profit: "0" },
  ];
  assert.deepEqual(
    sortProductRows(rows, { key: "margin", direction: "asc" }).map(
      (row) => row.code,
    ),
    ["b", "a", "c"],
  );
  assert.deepEqual(
    sortProductRows(rows, { key: "margin", direction: "desc" }).map(
      (row) => row.code,
    ),
    ["a", "b", "c"],
  );
});
