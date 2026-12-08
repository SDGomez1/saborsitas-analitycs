import test from "node:test";
import assert from "node:assert/strict";
import {
  buildStock,
  localTime,
  receiptTime,
  variantKey,
} from "../lib/inventory-stock.mjs";

const purchase = (confirmedAt, quantity = 2) => ({
  status: "received",
  order: {
    confirmedAt,
    items: [
      { name: "Caja", options: "SI", quantity, totalCents: quantity * 120000 },
    ],
  },
});
const count = (quantity = 10, day = "2026-12-01") => ({
  kind: "count",
  code: "A",
  warehouse: "Local",
  quantity,
  at: localTime(day),
  createdAt: 1,
});
const sale = (quantity = 3, hour = "14") => ({
  kind: "product",
  key: "A",
  label: "Arepa",
  warehouse: "Local",
  day: "2026-12-03",
  hour,
  quantity,
  returned: 1,
  cost: String(quantity * 200000000),
  internal: true,
});
const input = (overrides) => ({
  purchases: [purchase("2026-12-02T22:14:00")],
  mappings: [
    { key: variantKey("Caja", "SI"), components: [{ code: "A", units: 6 }] },
  ],
  events: [count()],
  facts: [sale()],
  warehouse: "Local",
  through: localTime("2026-12-03", "15"),
  ranges: [{ from: "2026-10-01", to: "2026-12-02" }],
  ...overrides,
});

test("receipt uses the next calendar day at 15:00 Bogota across year boundaries", () => {
  assert.equal(
    new Date(receiptTime({ confirmedAt: "2026-12-31T23:59:00" })).toISOString(),
    "2027-01-01T20:00:00.000Z",
  );
  assert.equal(
    variantKey("  CAJA  Grande ", "si"),
    variantKey("caja grande", "SI"),
  );
});

test("pack receipts switch at exactly 15:00 and exclude later sales and other warehouses", () => {
  const before = buildStock(input({ through: localTime("2026-12-03", "14") }))
    .products[0];
  assert.equal(before.incoming, 12);
  assert.equal(before.available, 10);
  const row = buildStock(
    input({
      facts: [sale(), sale(4, "15"), { ...sale(99), warehouse: "Other" }],
    }),
  ).products[0];
  assert.equal(row.received, 12);
  assert.equal(row.available, 19);
  assert.equal(row.internal, 3);
  assert.equal(row.returned, 1);
  assert.equal(row.purchaseUnitCost, 200);
  assert.equal(row.vendtyUnitCost, 200);
});

test("physical counts reset prior movement and signed adjustments explicitly restore returns", () => {
  const events = [
    count(),
    count(5, "2026-12-03"),
    {
      kind: "adjustment",
      code: "A",
      warehouse: "Local",
      quantity: -2,
      at: localTime("2026-12-02"),
    },
    {
      kind: "adjustment",
      code: "A",
      warehouse: "Local",
      quantity: 1,
      at: localTime("2026-12-03"),
    },
  ];
  const row = buildStock(input({ events })).products[0];
  assert.equal(row.available, 15);
  assert.equal(row.adjustments, 1);
});

test("missing counts, mappings, or report coverage prevent confident replenishment", () => {
  assert.equal(buildStock(input({ events: [] })).products[0].available, null);
  assert.equal(buildStock(input({ ranges: [] })).products[0].suggested, null);
  const result = buildStock(
    input({
      purchases: [
        purchase("2026-12-02T22:14:00"),
        {
          status: "received",
          order: {
            confirmedAt: "2026-12-01T00:00:00",
            items: [
              { name: "Unknown", options: "", quantity: 1, totalCents: 1 },
            ],
          },
        },
      ],
    }),
  );
  assert.equal(result.unmapped.length, 1);
  assert.equal(result.products[0].suggested, null);
  assert.equal(
    buildStock(
      input({
        purchases: [{ ...purchase("2026-12-02T22:14:00"), status: "review" }],
      }),
    ).products[0].received,
    0,
  );
});

test("unmapped purchases superseded by physical counts do not invalidate the current balance", () => {
  const result = buildStock(
    input({
      events: [count(10, "2026-12-03")],
      mappings: [],
      purchases: [purchase("2026-12-01T12:00:00")],
    }),
  );
  assert.equal(result.unmapped.length, 0);
  assert.equal(result.products[0].available, 7);
  assert.equal(result.products[0].reliable, true);
});

test("demand includes consumption, suggestions deduct incoming units and bundles do not invent cost splits", () => {
  const row = buildStock(
    input({
      events: [count(28)],
      purchases: [purchase("2026-12-03T22:00:00")],
      facts: [sale(28)],
      targetDays: 21,
    }),
  ).products[0];
  assert.equal(row.daily, 1);
  assert.equal(row.suggested, 9);
  assert.equal(
    buildStock(input({ events: [count(0)], facts: [sale(28)] })).products[0]
      .suggested,
    null,
  );
  const bundle = buildStock(
    input({
      mappings: [
        {
          key: variantKey("Caja", "SI"),
          components: [
            { code: "A", units: 0.25 },
            { code: "B", units: 2 },
          ],
        },
      ],
    }),
  );
  assert.equal(bundle.products.find((row) => row.code === "A").received, 0.5);
  assert.equal(
    bundle.products.find((row) => row.code === "A").purchaseUnitCost,
    null,
  );
});
