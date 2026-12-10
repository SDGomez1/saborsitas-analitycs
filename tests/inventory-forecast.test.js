import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPurchaseForecast,
  forecastDemand,
  isForecastProduct,
} from "../lib/inventory-forecast.mjs";
import { localTime, variantKey } from "../lib/inventory-stock.mjs";
import { addDays } from "../lib/vendty-schedule.mjs";

const series = (length, quantity = () => 2) =>
  Array.from({ length }, (_, i) => ({
    day: addDays("2026-10-01", i),
    quantity: quantity(i),
  }));
function input() {
  const daily = series(60);
  const invoices = daily.map(({ day, quantity }) => ({
    day,
    hour: "12",
    warehouse: "Local",
    internal: true,
    lines: [
      {
        code: "AAG_01",
        product: "Arepa Diva",
        category: "ALIMENTOS",
        quantity,
        returned: 1,
      },
    ],
  }));
  const facts = invoices.map((row) => ({
    ...row,
    kind: "product",
    key: "AAG_01",
    label: "Arepa Diva",
    quantity: 2,
    returned: 1,
    cost: "0",
  }));
  return {
    invoices,
    facts,
    days: 3,
    context: {
      settings: { warehouse: "Local", targetDays: 3 },
      through: localTime("2026-11-30"),
      ranges: [{ from: "2026-10-01", to: "2026-11-29" }],
      purchases: [],
      mappings: [],
      stale: false,
      hasReview: false,
      events: [
        {
          warehouse: "Local",
          kind: "count",
          code: "AAG_01",
          quantity: 1,
          at: localTime("2026-11-30"),
          createdAt: 1,
        },
      ],
    },
  };
}

test("eligibility uses the production AA codes and actual categories, with explicit exclusions", () => {
  for (const item of [
    { code: "AAG_01", category: "ALIMENTOS" },
    { code: "aam_02", category: "ALIMENTOS" },
    { code: "X", category: "AA" },
    { code: "X", category: "Arépas gourmet" },
  ])
    assert.equal(isForecastProduct(item), true);
  for (const category of ["BEBIDA", "BEBIDAS", "POSTRES", "COMBO"])
    assert.equal(isForecastProduct({ code: "AA_1", category }), false);
  assert.equal(
    isForecastProduct({ code: "BG_01", category: "ALIMENTOS" }),
    false,
  );
  assert.equal(isForecastProduct({ code: "X", category: "SABANA" }), false);
});

test("constant demand nets verified stock, includes internal consumption and never double subtracts returns", () => {
  const result = buildPurchaseForecast(input());
  assert.equal(result.products.length, 1);
  assert.deepEqual(result.products[0].reasons, []);
  assert.equal(result.products[0].projection.demand, 6);
  assert.equal(result.products[0].projection.buffer, 0);
  assert.equal(result.products[0].suggested, 5);
  assert.equal(result.from, "2026-10-01");
});

test("weekly seasonality wins chronological validation and future observations never train an earlier prediction", () => {
  const values = series(70, (i) => (i % 7 === 0 ? 21 : 0));
  const forecast = forecastDemand(
    values,
    localTime(addDays("2026-10-01", 70)),
    2,
  );
  assert.equal(forecast.method, "weekdayMean");
  assert.equal(forecast.demand, 21);
  assert.equal(forecast.mae, 0);
  assert.ok(forecast.baselineMae > 0);
  const changed = forecastDemand(
    series(21, (i) => (i === 20 ? 100 : 0)),
    localTime("2026-10-22"),
    2,
  );
  assert.ok(changed.mae > 0);
});

test("all historical days affect training beyond the old 28-day window", () => {
  const a = forecastDemand(
    series(60, () => 2),
    localTime("2026-11-30"),
    3,
  );
  const b = forecastDemand(
    series(60, (i) => (i < 32 ? 20 : 2)),
    localTime("2026-11-30"),
    3,
  );
  assert.equal(a.observedDays, 60);
  assert.equal(b.observedDays, 60);
  assert.notDeepEqual(a, b);
});

test("missing dates stay unknown, confirmed zero days count, and the current incomplete day is excluded", () => {
  const data = input();
  data.invoices = data.invoices.filter(
    (row) => row.day !== "2026-11-01" && row.day !== "2026-11-02",
  );
  data.context.ranges = [
    { from: "2026-10-01", to: "2026-10-31" },
    { from: "2026-11-02", to: "2026-11-29" },
  ];
  data.invoices.push({
    ...data.invoices[0],
    day: "2026-11-30",
    hour: "09",
    lines: [{ ...data.invoices[0].lines[0], quantity: 1000 }],
  });
  data.context.through = localTime("2026-11-30", "12");
  const result = buildPurchaseForecast(data);
  assert.equal(result.unknownDays, 1);
  assert.equal(result.to, "2026-11-29");
  assert.equal(result.products[0].projection.observedDays, 59);
  assert.ok(result.products[0].projection.demand < 10);
});

test("incoming packs offset demand only if they arrive inside the horizon", () => {
  const data = input();
  data.context.mappings = [
    { key: variantKey("Caja", ""), components: [{ code: "AAG_01", units: 2 }] },
  ];
  data.context.purchases = ["2026-11-30", "2026-12-03"].map((day) => ({
    status: "received",
    order: {
      confirmedAt: `${day}T20:00:00`,
      items: [{ name: "Caja", options: "", quantity: 1, totalCents: 1000 }],
    },
  }));
  const row = buildPurchaseForecast(data).products[0];
  assert.equal(row.incoming, 2);
  assert.equal(row.suggested, 3);
  data.context.events[0].quantity = 100;
  assert.equal(buildPurchaseForecast(data).products[0].suggested, 0);
});

test("missing or negative balances use zero without replacing the stored balance", () => {
  for (const change of [
    (data) => {
      data.context.events = [];
    },
    (data) => {
      data.context.events[0].at = localTime("2026-11-01");
    },
  ]) {
    const data = input();
    change(data);
    const before = JSON.stringify(data);
    const row = buildPurchaseForecast(data).products[0];
    assert.equal(row.suggested, 6);
    assert.equal(row.stockUsed, 0);
    assert.equal(row.stockAssumedZero, true);
    assert.ok(row.projection);
    assert.deepEqual(row.reasons, []);
    assert.equal(JSON.stringify(data), before);
  }
});

test("sync status, review and unmapped purchases do not replace a calculated balance with zero", () => {
  for (const change of [
    (data) => {
      data.context.stale = true;
    },
    (data) => {
      data.context.hasReview = true;
    },
    (data) => {
      data.context.purchases = [
        {
          status: "received",
          order: {
            confirmedAt: "2026-11-30T20:00:00",
            items: [{ name: "Unknown", options: "", quantity: 1 }],
          },
        },
      ];
    },
  ]) {
    const data = input();
    change(data);
    const result = buildPurchaseForecast(data);
    assert.equal(result.products[0].stockUsed, 1);
    assert.equal(result.products[0].suggested, 5);
    assert.equal(result.products[0].stockAssumedZero, false);
    assert.ok(result.warnings.length);
  }
});

test("purchase planning uses the latest base count plus only subsequent receipts, sales and adjustments", () => {
  const data = input();
  data.context.stale = true;
  data.context.hasReview = true;
  data.context.ranges = [{ from: "2026-10-01", to: "2026-11-27" }];
  data.context.events = [
    { ...data.context.events[0], quantity: 100, at: localTime("2026-11-01") },
    { ...data.context.events[0], quantity: 6, at: localTime("2026-11-28") },
    {
      ...data.context.events[0],
      kind: "adjustment",
      quantity: 100,
      at: localTime("2026-11-27"),
    },
    {
      ...data.context.events[0],
      kind: "adjustment",
      quantity: -1,
      at: localTime("2026-11-29", "16"),
    },
  ];
  data.context.mappings = [
    { key: variantKey("Caja", ""), components: [{ code: "AAG_01", units: 1 }] },
  ];
  data.context.purchases = [
    ["2026-11-26", 100],
    ["2026-11-28", 2],
    ["2026-11-30", 1],
  ].map(([day, quantity]) => ({
    status: "received",
    order: {
      confirmedAt: `${day}T20:00:00`,
      items: [{ name: "Caja", options: "", quantity, totalCents: 1000 }],
    },
  }));
  const before = JSON.stringify(data);
  const result = buildPurchaseForecast(data);
  const row = result.products[0];
  assert.equal(row.available, 3);
  assert.equal(row.stockUsed, 3);
  assert.equal(row.stockAssumedZero, false);
  assert.equal(row.incoming, 1);
  assert.equal(row.projection.demand, 6);
  assert.equal(row.suggested, 2);
  assert.equal(JSON.stringify(data), before);
});

test("recent sales gaps are disclosed and do not erase a verified count taken after the gap", () => {
  const data = input();
  data.context.ranges[0].to = "2026-11-28";
  const result = buildPurchaseForecast(data);
  assert.equal(result.products[0].stockUsed, 1);
  assert.equal(result.products[0].stockAssumedZero, false);
  assert.equal(result.products[0].suggested, 5);
  assert.ok(result.warnings.some((warning) => warning.includes("cobertura")));
});

test("verified stock, including an actual zero count, is preserved per product", () => {
  const data = input();
  data.invoices.push(
    ...data.invoices.map((invoice) => ({
      ...invoice,
      lines: [{ ...invoice.lines[0], code: "AAG_02", quantity: 1 }],
    })),
  );
  data.facts.push(
    ...data.facts.map((fact) => ({ ...fact, key: "AAG_02", quantity: 1 })),
  );
  const result = buildPurchaseForecast(data);
  const verified = result.products.find((row) => row.code === "AAG_01");
  const assumed = result.products.find((row) => row.code === "AAG_02");
  assert.equal(verified.stockUsed, 1);
  assert.equal(verified.suggested, 5);
  assert.equal(verified.stockAssumedZero, false);
  assert.equal(assumed.available, null);
  assert.equal(assumed.stockUsed, 0);
  assert.equal(assumed.suggested, 3);
  assert.equal(assumed.stockAssumedZero, true);
  assert.equal(result.totalSuggested, 8);
  assert.equal(result.assumedStockCount, 1);
  data.context.events[0].quantity = 0;
  const zero = buildPurchaseForecast(data).products.find(
    (row) => row.code === "AAG_01",
  );
  assert.equal(zero.stockUsed, 0);
  assert.equal(zero.stockAssumedZero, false);
});

test("a zero stock assumption still deducts only mapped confirmed arrivals within the horizon", () => {
  const data = input();
  data.context.events = [];
  data.context.hasReview = true;
  data.context.mappings = [
    { key: variantKey("Caja", ""), components: [{ code: "AAG_01", units: 2 }] },
  ];
  const order = {
    confirmedAt: "2026-11-30T20:00:00",
    items: [{ name: "Caja", options: "", quantity: 1, totalCents: 1000 }],
  };
  data.context.purchases = [
    { status: "received", order },
    { status: "review", order },
  ];
  const result = buildPurchaseForecast(data);
  assert.equal(result.products[0].stockUsed, 0);
  assert.equal(result.products[0].incoming, 2);
  assert.equal(result.products[0].suggested, 4);
  assert.equal(result.blockedCount, 0);
  assert.ok(result.warnings.some((warning) => warning.includes("revisión")));
});

test("other warehouses, beverages, desserts and reclassified codes never enter the recommendation", () => {
  const data = input();
  data.invoices.push({
    ...data.invoices[0],
    warehouse: "Other",
    lines: [
      { code: "AA_OTHER", product: "Other", category: "AA", quantity: 100 },
    ],
  });
  for (const [code, category] of [
    ["BG_01", "BEBIDA"],
    ["PP_01", "POSTRES"],
    ["AA_BAD", "POSTRES"],
  ])
    data.invoices.push({
      ...data.invoices[0],
      lines: [{ code, category, product: "Excluded", quantity: 100 }],
    });
  assert.deepEqual(
    buildPurchaseForecast(data).products.map((row) => row.code),
    ["AAG_01"],
  );
  data.invoices.push({
    ...data.invoices[0],
    day: "2026-11-29",
    lines: [{ ...data.invoices[0].lines[0], category: "POSTRES" }],
  });
  assert.equal(buildPurchaseForecast(data).products.length, 0);
});

test("short history and insufficient horizon validation never produce a purchase", () => {
  assert.equal(forecastDemand(series(10), localTime("2026-11-30"), 3), null);
  const data = input();
  data.days = 90;
  const row = buildPurchaseForecast(data).products[0];
  assert.equal(row.suggested, null);
  assert.equal(row.projection.evaluated, false);
  for (const days of [0, -1, 1.5, 91])
    assert.throws(() => buildPurchaseForecast({ ...data, days }), /1 a 90/);
});

test("an AA product with a physical count but no sales history remains visible without an invented forecast", () => {
  const data = input();
  data.context.events.push({
    ...data.context.events[0],
    code: "AAP_NEW",
    quantity: 8,
  });
  const row = buildPurchaseForecast(data).products.find(
    (row) => row.code === "AAP_NEW",
  );
  assert.equal(row.available, 8);
  assert.equal(row.projection, null);
  assert.equal(row.suggested, null);
});

test("a partial-day horizon prorates the boundary weekdays without treating partial sales as full days", () => {
  const values = series(70, (i) => (i % 7 === 0 ? 24 : 0));
  const result = forecastDemand(
    values,
    localTime(addDays("2026-10-01", 70), "12"),
    2,
  );
  assert.equal(result.method, "weekdayMean");
  assert.equal(result.demand, 12);
});
