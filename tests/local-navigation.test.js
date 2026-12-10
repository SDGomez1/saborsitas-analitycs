import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyzeTransactions } from "../lib/transactions-model.js";
import {
  localHref,
  localViewFromSegments,
  localViews,
  readLocalNavigation,
} from "../lib/local-navigation.mjs";

const data = JSON.parse(
  readFileSync(new URL("../data/transactions.json", import.meta.url), "utf8"),
);
const initial = {
  from: data.from,
  to: data.to,
  hour: "",
  warehouse: "",
  payment: "",
  scope: "all",
};
const parse = (href) => new URL(href, "https://example.test");

test("every local screen has a valid reloadable route", () => {
  for (const view of localViews) {
    const url = parse(localHref(view));
    const segments = url.pathname.split("/").slice(2);
    assert.equal(localViewFromSegments(segments), view);
  }
  assert.equal(localViewFromSegments(["missing"]), null);
  assert.equal(localViewFromSegments(["invoices", "unexpected"]), null);
  assert.equal(localViewFromSegments(["summary"]), null);
  assert.throws(() => localHref("https://evil.test"));
});

test("invoice and basket routes restore the same records and shared filters", () => {
  const analysis = analyzeTransactions(data, initial);
  const pair = analysis.baskets[0];
  const invoice = analysis.invoices.find((item) => pair.invoiceIds.includes(item.id));
  const list = localHref("baskets", "", { ...initial, warehouse: invoice.warehouse });
  const pairRoute = localHref("invoices", parse(list).searchParams, { pair: pair.key });
  const detailRoute = localHref("invoices", parse(pairRoute).searchParams, { invoice: invoice.id });
  const state = readLocalNavigation(parse(detailRoute).searchParams, initial, data);
  const restored = analyzeTransactions(data, state.filters);
  assert.equal(state.selected, invoice.id);
  assert.equal(state.pairKey, pair.key);
  assert.equal(state.filters.warehouse, invoice.warehouse);
  assert.ok(restored.invoices.some((item) => item.id === state.selected));
  assert.ok(restored.baskets.some((item) => item.key === state.pairKey));
  const previous = readLocalNavigation(parse(pairRoute).searchParams, initial, data);
  assert.equal(previous.selected, "");
  assert.equal(previous.pairKey, pair.key);
  assert.equal(readLocalNavigation(parse(list).searchParams, initial, data).pairKey, "");
});

test("drilling into a day preserves the source date range in history", () => {
  const source = localHref("time", "", initial);
  const day = data.rows[0].day;
  const destination = localHref("invoices", parse(source).searchParams, { from: day, to: day });
  const detail = readLocalNavigation(parse(destination).searchParams, initial, data);
  assert.equal(detail.filters.from, day);
  assert.equal(detail.filters.to, day);
  assert.deepEqual(readLocalNavigation(parse(source).searchParams, initial, data).filters, initial);
});

test("untrusted date and selection parameters cannot expand report work unboundedly", () => {
  for (const query of [
    "from=0001-01-01&to=9999-12-31",
    "from=2026-02-30&to=not-a-date",
    `from=${data.to}&to=${data.from}`,
  ]) {
    const state = readLocalNavigation(new URLSearchParams(query), initial, data);
    assert.equal(state.filters.from, initial.from);
    assert.equal(state.filters.to, initial.to);
  }
  const state = readLocalNavigation(new URLSearchParams("hour=99&scope=invalid&sort=constructor"), initial, data);
  assert.equal(state.filters.hour, "");
  assert.equal(state.filters.scope, "all");
  assert.equal(state.productSort, "net");
});

test("query updates encode special characters and clear only requested selections", () => {
  const search = "Café & té + pan / 50%";
  const url = parse(localHref("products", "scope=internal&invoice=old", { search, invoice: null }));
  const state = readLocalNavigation(url.searchParams, initial, data);
  assert.equal(state.search, search);
  assert.equal(state.filters.scope, "internal");
  assert.equal(state.selected, "");
});
