import test from "node:test";
import assert from "node:assert/strict";
import { buildFacts, summarizeAnalytics } from "../lib/analytics.mjs";
import { buildRestaurantInsights } from "../lib/restaurant-insights.mjs";
import {
  formatMoney,
  formatQuantity,
  formatDay,
} from "../lib/analytics-display.mjs";

const line = (code, values = {}) => ({
  code,
  product: code,
  category: "Comida",
  supplier: "Proveedor",
  quantity: 1,
  returned: 0,
  net: "100000000",
  tax: "19000000",
  gross: "119000000",
  cost: "40000000",
  discount: "0",
  profit: "60000000",
  ...values,
});
const invoice = (key, lines, values = {}) => ({
  key,
  day: "2026-11-10",
  hour: "12",
  warehouse: "Local",
  payment: "Efectivo",
  internal: false,
  mixed: false,
  lines,
  ...Object.fromEntries(
    ["net", "tax", "gross", "cost", "discount", "profit"].map((field) => [
      field,
      lines.reduce((sum, row) => sum + BigInt(row[field]), 0n).toString(),
    ]),
  ),
  quantity: lines.reduce((sum, row) => sum + row.quantity, 0),
  returned: lines.reduce((sum, row) => sum + row.returned, 0),
  ...values,
});
const analyze = (invoices, filters = {}) =>
  summarizeAnalytics(invoices, buildFacts(invoices), {
    from: "2026-11-10",
    to: "2026-11-12",
    ...filters,
  });

test("sales, costs and invoice averages retain their different tax bases", () => {
  const data = analyze([
    invoice("1", [line("A")]),
    invoice("2", [line("A"), line("B")]),
  ]);
  const result = buildRestaurantInsights(data);
  assert.equal(result.count, 2);
  assert.equal(result.netAverage, "150000000");
  assert.equal(result.grossAverage, "178500000");
  assert.equal(result.costShare, 0.4);
  assert.equal(result.contributionShare, 0.6);
  assert.equal(result.products[0].contribution, "60000000");
  assert.equal(result.unobservedDays, 2);
});

test("unit contribution and display preserve fractional units and large exact money", () => {
  const data = analyze([
    invoice("1", [
      line("A", {
        quantity: 0.25,
        net: "9007199254740993",
        tax: "0",
        gross: "9007199254740993",
        cost: "1",
        profit: "9007199254740992",
      }),
    ]),
  ]);
  const result = buildRestaurantInsights(data);
  assert.equal(result.products[0].contribution, "36028797018963968");
  assert.equal(result.netAverage, "9007199254740993");
  assert.equal(formatMoney("9007199254740993"), "$ 9.007.199.254,74");
  assert.equal(formatMoney("-1005000"), "-$ 1,01");
  assert.equal(formatMoney(null), "Sin datos");
  assert.equal(formatMoney("-1"), "Menos de $ 0,01 (negativo)");
  assert.equal(formatMoney("7000"), "Menos de $ 0,01");
  assert.equal(formatMoney("-9999"), "Menos de $ 0,01 (negativo)");
  assert.equal(formatMoney("10000"), "$ 0,01");
  assert.equal(formatQuantity(0.004001), "0,004001");
  assert.notEqual(formatDay("2025-01-01"), formatDay("2026-01-01"));
});

test("empty selection has no peak, average, ratios or suggested products", () => {
  const result = buildRestaurantInsights(analyze([]));
  assert.equal(result.count, 0);
  assert.equal(result.grossAverage, null);
  assert.equal(result.netAverage, null);
  assert.equal(result.costShare, null);
  assert.equal(result.contributionShare, null);
  assert.equal(result.lossFrequency, null);
  assert.deepEqual(result.peakHours, []);
  assert.deepEqual(result.topContributors, []);
  assert.deepEqual(result.pairs, []);
});

test("zero and negative sales do not create cost ratios and losses stay visible", () => {
  for (const net of ["0", "-100000000"]) {
    const result = buildRestaurantInsights(
      analyze([
        invoice("1", [
          line("A", {
            net,
            gross: net,
            tax: "0",
            profit: (BigInt(net) - 40000000n).toString(),
          }),
        ]),
      ]),
    );
    assert.equal(result.costShare, null);
    assert.equal(result.contributionShare, null);
    assert.equal(result.lossProducts.length, 1);
    assert.equal(result.lossFrequency, 1);
  }
});

test("hours rank invoice counts not sales, preserve ties and respect hour filter", () => {
  const invoices = [
    invoice("1", [line("A")]),
    invoice("2", [line("B")], { hour: "13" }),
    invoice(
      "3",
      [
        line("C", {
          net: "900000000",
          gross: "919000000",
          profit: "860000000",
        }),
      ],
      { hour: "14" },
    ),
  ];
  const data = analyze(invoices);
  const result = buildRestaurantInsights(data);
  assert.deepEqual(
    result.peakHours.map((hour) => hour.hour),
    ["12", "13", "14"],
  );
  assert.equal(result.peakShare, 1 / 3);
  const filtered = buildRestaurantInsights(analyze(invoices, { hour: "12" }), {
    hour: "12",
  });
  assert.deepEqual(filtered.peakHours, []);
  assert.equal(filtered.peakShare, null);
});

test("basket attachment uses invoices containing the base and counts repeated products once", () => {
  const data = analyze([
    invoice("1", [line("A"), line("A"), line("B")]),
    invoice("2", [line("A")]),
    invoice("3", [line("A")]),
    invoice("4", [line("C")]),
  ]);
  const result = buildRestaurantInsights(data);
  assert.equal(result.pairs[0].baseCount, 3);
  assert.equal(result.pairs[0].count, 1);
  assert.equal(result.pairs[0].attachment, 1 / 3);
  assert.equal(result.pairs[0].withoutComplement, 2);
  const reverse = buildRestaurantInsights({
    ...data,
    baskets: [{ ...data.baskets[0], codes: ["B", "A"] }],
  });
  assert.equal(reverse.pairs[0].baseCount, 1);
  assert.equal(reverse.pairs[0].attachment, 1);
  assert.equal(reverse.pairs[0].withoutComplement, 0);
  const inconsistent = buildRestaurantInsights({
    ...data,
    baskets: [{ ...data.baskets[0], count: 4 }],
  });
  assert.deepEqual(inconsistent.pairs, []);
});

test("employee scope, reported returns, zero costs and discounts retain source meaning", () => {
  const invoices = [
    invoice(
      "1",
      [
        line("A", {
          returned: 1,
          cost: "0",
          profit: "100000000",
          discount: "5000000",
        }),
        line("B"),
      ],
      { internal: true },
    ),
    invoice("2", [line("C")]),
  ];
  const data = analyze(invoices, { scope: "internal" });
  const result = buildRestaurantInsights(data);
  assert.equal(result.count, 1);
  assert.equal(
    result.products.find((product) => product.code === "A").contribution,
    "100000000",
  );
  assert.equal(result.costReviewProducts.length, 1);
  assert.equal(result.discountFrequency, 1);
  assert.equal(result.pairs[0].count, 1);
  assert.equal(data.totals.returned, 1);
});
