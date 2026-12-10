import test from "node:test";
import assert from "node:assert/strict";
import {
  buildStockComparison,
  localTime,
  variantKey,
} from "../lib/inventory-stock.mjs";

const count = (code, quantity, day) => ({
  code,
  quantity,
  at: localTime(day),
  warehouse: "Local",
  kind: "count",
  createdAt: 1,
});
const sale = (day, quantity, code = "A") => ({
  kind: "product",
  warehouse: "Local",
  key: code,
  label: code,
  day,
  hour: "00",
  quantity,
  returned: 0,
  cost: "0",
});
const purchase = (confirmedAt, name = "Caja", source) => ({
  status: "received",
  order: {
    confirmedAt,
    source,
    items: [{ name, options: "", quantity: 1, totalCents: 100 }],
  },
});
const input = (overrides = {}) => ({
  at: localTime("2026-12-10"),
  warehouse: "Local",
  events: [count("A", 7, "2026-12-08"), count("A", 2, "2026-12-10")],
  facts: [sale("2026-12-08", 2), sale("2026-12-09", 1)],
  purchases: [],
  mappings: [],
  ranges: [{ from: "2026-12-08", to: "2026-12-09" }],
  salesThrough: localTime("2026-12-10"),
  purchasesPending: false,
  ...overrides,
});

test("closing comparison uses the previous baseline and movements strictly before the new count", () => {
  const data = input();
  data.events.push(
    count("A", 100, "2026-12-11"),
    { ...count("A", 99, "2026-12-09"), warehouse: "Other" },
    { ...count("A", 1, "2026-12-09"), kind: "adjustment" },
    { ...count("A", 50, "2026-12-10"), kind: "adjustment" },
  );
  data.facts.push(sale("2026-12-07", 100), sale("2026-12-10", 100), {
    ...sale("2026-12-09", 100),
    warehouse: "Other",
  });
  data.mappings = [
    { key: variantKey("Caja", ""), components: [{ code: "A", units: 6 }] },
  ];
  data.purchases = [
    purchase("2026-12-08T10:00:00"),
    purchase("2026-12-10T00:00:00", "Caja", "dispapeles"),
    purchase("2026-12-10T10:00:00", "Unmapped"),
  ];
  const [row] = buildStockComparison(data);
  assert.equal(row.previous.quantity, 7);
  assert.equal(row.expected, 11);
  assert.equal(row.actual, 2);
  assert.equal(row.difference, -9);
  assert.equal(row.sold, 3);
  assert.equal(row.received, 6);
  assert.equal(row.adjustments, 1);
  assert.deepEqual(row.issues, []);
});

test("each product uses its own latest prior count, preserves zeros, and leaves first counts uncomparable", () => {
  const rows = buildStockComparison(
    input({
      events: [
        count("A", 7, "2026-12-08"),
        count("A", 1, "2026-12-09"),
        count("A", 0, "2026-12-10"),
        count("B", 0, "2026-12-08"),
        count("B", 3, "2026-12-10"),
        count("C", 4, "2026-12-10"),
        count("D", 4, "2026-12-08"),
      ],
    }),
  );
  assert.equal(rows.length, 3);
  assert.equal(rows[0].expected, 0);
  assert.equal(rows[0].difference, 0);
  assert.equal(rows[0].previous.at, localTime("2026-12-09"));
  assert.equal(rows[1].difference, 3);
  assert.equal(rows[2].expected, null);
  assert.equal(rows[2].difference, null);
  assert.deepEqual(rows[2].issues, ["Sin conteo anterior"]);
});

test("historical uncertainty is explicit while negative stock remains a visible discrepancy", () => {
  const [row] = buildStockComparison(
    input({
      facts: [sale("2026-12-09", 10)],
      ranges: [],
      salesThrough: localTime("2026-12-09"),
      purchasesPending: true,
      purchases: [
        purchase("2026-12-08T10:00:00", "Unknown"),
        { status: "review" },
      ],
    }),
  );
  assert.equal(row.expected, -3);
  assert.equal(row.difference, 5);
  assert.deepEqual(row.issues, [
    "Cobertura de ventas incompleta",
    "Compras pendientes de sincronizar",
    "Compras pendientes de revisión",
    "Compras sin equivalencia",
  ]);
});

test("missing mappings and reviews outside the product period do not invalidate the comparison", () => {
  const [row] = buildStockComparison(
    input({
      purchases: [
        purchase("2026-12-06T10:00:00", "Old"),
        purchase("2026-12-10T10:00:00", "Future"),
        { status: "review", source: "dispapeles" },
      ],
    }),
  );
  assert.deepEqual(row.issues, []);
});

test("decimal quantities produce exact differences at inventory precision", () => {
  const [row] = buildStockComparison(
    input({
      events: [count("A", 0.3, "2026-12-08"), count("A", 0.1, "2026-12-10")],
      facts: [sale("2026-12-09", 0.2)],
    }),
  );
  assert.equal(row.expected, 0.1);
  assert.equal(row.difference, 0);
});
