import test from "node:test";
import assert from "node:assert/strict";
import { buildFacts, summarizeAnalytics } from "../lib/analytics.mjs";
import { buildProductInsights } from "../lib/product-insights.mjs";

const product = (code, values = {}) => ({
  code,
  name: code,
  invoiceCount: 1,
  discount: "0",
  ...values,
});

test("product presence counts invoices once despite repeated lines and respects filters", () => {
  const line = (code) => ({
    code,
    product: code,
    category: "Comida",
    supplier: "Proveedor",
    quantity: 2,
    net: "100",
    gross: "100",
    cost: "50",
    profit: "50",
    discount: "10",
  });
  const invoices = [
    {
      day: "2026-11-10",
      hour: "12",
      warehouse: "A",
      payment: "Efectivo",
      internal: false,
      lines: [line("P"), line("P"), line("Q")],
    },
    {
      day: "2026-11-10",
      hour: "13",
      warehouse: "A",
      payment: "Efectivo",
      internal: false,
      lines: [line("P")],
    },
    {
      day: "2026-11-10",
      hour: "12",
      warehouse: "B",
      payment: "Efectivo",
      internal: false,
      lines: [line("Q")],
    },
  ].map((invoice) => ({
    ...invoice,
    ...Object.fromEntries(
      ["net", "gross", "cost", "profit", "discount"].map((key) => [
        key,
        invoice.lines
          .reduce((sum, row) => sum + BigInt(row[key]), 0n)
          .toString(),
      ]),
    ),
  }));
  const facts = buildFacts(invoices);
  const data = summarizeAnalytics(invoices, facts, {
    from: "2026-11-10",
    to: "2026-11-10",
    warehouse: "A",
  });
  const result = buildProductInsights(data);
  assert.deepEqual(
    result.popularProducts.map(({ code, invoiceCount, invoiceShare }) => ({
      code,
      invoiceCount,
      invoiceShare,
    })),
    [
      { code: "P", invoiceCount: 2, invoiceShare: 1 },
      { code: "Q", invoiceCount: 1, invoiceShare: 0.5 },
    ],
  );
  assert.equal(result.positiveDiscount, "40");
  const hourData = summarizeAnalytics(invoices, facts, {
    from: "2026-11-10",
    to: "2026-11-10",
    warehouse: "A",
    hour: "13",
  });
  assert.deepEqual(
    buildProductInsights(hourData).popularProducts.map((row) => row.code),
    ["P"],
  );
});

test("discount rankings preserve large exact amounts and exclude nonpositive products from the denominator", () => {
  const products = [
    product("A", { discount: "9007199254740992001" }),
    product("B", { discount: "9007199254740992002" }),
    product("C", { discount: "-9007199254740992000" }),
    product("D"),
  ];
  const original = structuredClone(products);
  const result = buildProductInsights({ count: 4, products });
  assert.deepEqual(
    result.discountedProducts.map((row) => row.code),
    ["B", "A"],
  );
  assert.equal(result.positiveDiscount, "18014398509481984003");
  assert.equal(result.discountedProducts[0].discountShare, 0.5);
  assert.equal(result.hasNegativeDiscount, true);
  assert.deepEqual(products, original);
});

test("empty results and absent invoice denominator do not invent percentages", () => {
  assert.deepEqual(buildProductInsights({ products: [] }), {
    invoiceCount: 0,
    popularProducts: [],
    discountedProducts: [],
    positiveDiscount: "0",
    hasNegativeDiscount: false,
  });
  assert.equal(
    buildProductInsights({ products: [product("A")] }).popularProducts[0]
      .invoiceShare,
    null,
  );
});

test("equal counts and discounts use product code for stable ordering", () => {
  const result = buildProductInsights({
    invoiceCount: 2,
    products: [
      product("B", { discount: "5" }),
      product("A", { discount: "5" }),
    ],
  });
  assert.deepEqual(
    result.popularProducts.map((row) => row.code),
    ["A", "B"],
  );
  assert.deepEqual(
    result.discountedProducts.map((row) => row.code),
    ["A", "B"],
  );
  assert.equal(result.popularProducts[0].invoiceShare, 0.5);
});
