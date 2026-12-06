import test from "node:test";
import assert from "node:assert/strict";
import { rankHourlyProducts } from "../lib/product-hourly.mjs";

test("hourly products rank fractional units and keep hours separate without mutating input", () => {
  const rows = [
    {
      hour: "18",
      products: [
        { code: "A", quantity: 2.5, net: "9007199254740993" },
        { code: "B", quantity: 3.25, net: "9007199254740992" },
      ],
    },
    { hour: "09", products: [{ code: "B", quantity: 1, net: "1000000" }] },
    { hour: "00", products: [] },
  ];
  const ranked = rankHourlyProducts(rows);
  assert.deepEqual(
    ranked.map((row) => row.hour),
    ["00", "09", "18"],
  );
  assert.deepEqual(
    ranked[2].products.map((row) => row.code),
    ["B", "A"],
  );
  assert.equal(ranked[1].products[0].quantity, 1);
  assert.equal(rows[0].products[0].code, "A");
  assert.deepEqual(
    rankHourlyProducts(rows, "net")[2].products.map((row) => row.code),
    ["A", "B"],
  );
});

test("hourly ranking includes zero and negative values with deterministic ties", () => {
  const products = [
    { code: "Z", quantity: 0, net: "0" },
    { code: "A", quantity: 0, net: "0" },
    { code: "B", quantity: -1, net: "-100" },
  ];
  assert.deepEqual(
    rankHourlyProducts([{ hour: "23", products }])[0].products.map(
      (row) => row.code,
    ),
    ["A", "Z", "B"],
  );
  assert.deepEqual(rankHourlyProducts(), []);
});
