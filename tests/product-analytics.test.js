import test from "node:test";
import assert from "node:assert/strict";
import { buildFacts, summarizeAnalytics, MONEY_KEYS } from "../lib/analytics.mjs";

function line(code, net, quantity = 1) {
  return {
    code,
    product: `Producto ${code}`,
    category: "Comida",
    supplier: "Proveedor",
    quantity,
    returned: 0,
    net: String(net),
    gross: String(net),
    tax: "0",
    cost: "1",
    profit: String(BigInt(net) - 1n),
    discount: "0",
  };
}

function invoice(key, lines, dimensions = {}) {
  return {
    key,
    day: "2026-12-01",
    hour: "12",
    warehouse: "Central",
    payment: "Cash",
    internal: false,
    mixed: false,
    ...dimensions,
    quantity: lines.reduce((sum, row) => sum + row.quantity, 0),
    returned: 0,
    ...Object.fromEntries(MONEY_KEYS.map((key) => [key, lines.reduce((sum, row) => sum + BigInt(row[key]), 0n).toString()])),
    lines,
  };
}

const invoices = [
  invoice("a", [line("A", "9007199254740993", 0.25), line("A", "7", 0.5), line("B", "10")]),
  invoice("b", [line("A", "9", 0.125)]),
  invoice("c", [line("A", "11")], { day: "2026-12-02" }),
  invoice("d", [line("A", "13")], { hour: "14" }),
  invoice("e", [line("A", "17")], { warehouse: "North" }),
  invoice("f", [line("A", "19")], { payment: "Card" }),
  invoice("g", [line("A", "23")], { internal: true }),
];
const range = { from: "2026-12-01", to: "2026-12-02" };
const analyze = (selection = {}, rows = invoices) => summarizeAnalytics(rows, buildFacts(rows), { ...range, ...selection });

test("product hours are opt-in and do not change existing report values", () => {
  const ordinary = analyze();
  assert.equal(Object.hasOwn(ordinary, "productHourly"), false);
  assert.deepEqual(analyze({ includeProductHours: false }), ordinary);
  const { productHourly, ...enabled } = analyze({ includeProductHours: true });
  assert.deepEqual(enabled, ordinary);
  assert.equal(productHourly.length, 24);
  assert.deepEqual(productHourly[0], { hour: "00", products: [] });
  assert.deepEqual(productHourly[23], { hour: "23", products: [] });
});

test("hourly products preserve exact money, fractional units and unique product invoices", () => {
  const result = analyze({ includeProductHours: true });
  const product = result.productHourly[12].products.find((row) => row.code === "A");
  assert.equal(product.net, "9007199254741079");
  assert.equal(product.invoiceCount, 6);
  assert.equal(product.quantity, 4.875);
  assert.equal(product.cost, "7");
  assert.equal(product.profit, "9007199254741072");
  for (const key of MONEY_KEYS) {
    assert.equal(result.productHourly.flatMap((hour) => hour.products).reduce((sum, row) => sum + BigInt(row[key]), 0n).toString(), result.totals[key]);
  }
  assert.equal(result.productHourly[14].products[0].net, "13");
});

test("hourly products honor date, hour, warehouse, payment and employee filters together", () => {
  const result = analyze({ includeProductHours: true, to: "2026-12-01", hour: "12", warehouse: "Central", payment: "Cash", scope: "external" });
  assert.deepEqual(result.productHourly.filter((hour) => hour.products.length).map((hour) => hour.hour), ["12"]);
  assert.deepEqual(result.productHourly[12].products.map(({ code, net, quantity, invoiceCount }) => ({ code, net, quantity, invoiceCount })), [
    { code: "A", net: "9007199254741009", quantity: 0.875, invoiceCount: 2 },
    { code: "B", net: "10", quantity: 1, invoiceCount: 1 },
  ]);
  const internal = analyze({ includeProductHours: true, scope: "internal" });
  assert.equal(internal.productHourly[12].products[0].net, "23");
  assert.equal(internal.productHourly[12].products[0].invoiceCount, 1);
  assert.ok(analyze({ includeProductHours: true, warehouse: "Missing" }).productHourly.every((hour) => hour.products.length === 0));
});

test("revenue ABC includes the crossing product and stops at an exact eighty percent boundary", () => {
  const crossing = analyze({}, [invoice("x", [line("A", "70"), line("B", "15"), line("C", "15")])]);
  assert.deepEqual(crossing.products.filter((row) => row.segment === "A").map((row) => row.code), ["A", "B"]);
  assert.equal(crossing.products[1].cumulative, 0.85);
  const exact = analyze({}, [invoice("x", [line("A", "80"), line("B", "20")])]);
  assert.deepEqual(exact.products.map((row) => row.segment), ["A", "B"]);
  for (const net of ["0", "-10"]) {
    assert.equal(analyze({}, [invoice("x", [line("A", net)])]).products[0].segment, "—");
  }
});
