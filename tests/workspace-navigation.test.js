import test from "node:test";
import assert from "node:assert/strict";
import {
  inventoryRoutes,
  salesNavigation,
  workspaceHref,
  workspaceRoute,
  workspaceRoutes,
} from "../lib/workspace-navigation.mjs";

test("every workspace and inventory screen has a distinct reloadable route", () => {
  for (const [view, path] of Object.entries(workspaceRoutes)) {
    assert.equal(workspaceRoute(path).view, view);
  }
  for (const [inventoryView, path] of Object.entries(inventoryRoutes)) {
    assert.deepEqual(workspaceRoute(path), {
      view: "inventory",
      inventoryView,
    });
  }
  for (const path of [
    "/unknown",
    "/products/unknown",
    "/inventory/unknown",
    "/signin",
    "/local",
  ]) {
    assert.equal(workspaceRoute(path), null);
  }
});

test("drilling into a day keeps independent history URLs with filters and details", () => {
  const summary = workspaceHref("/", "", {
    from: "2026-12-03",
    to: "2026-12-09",
    warehouse: "Local A & B",
    scope: "external",
    interval: "week",
  });
  const before = new URL(summary, "https://example.com");
  const invoices = workspaceHref("/invoices", before.searchParams, {
    from: "2026-12-04",
    to: "2026-12-04",
    hour: "09",
  });
  const detail = workspaceHref(
    "/invoices",
    new URL(invoices, before).searchParams,
    { invoice: "invoice-id" },
  );
  assert.equal(salesNavigation(before.search).to, "2026-12-09");
  const state = salesNavigation(new URL(detail, before).search);
  assert.equal(state.from, "2026-12-04");
  assert.equal(state.to, "2026-12-04");
  assert.equal(state.hour, "09");
  assert.equal(state.warehouse, "Local A & B");
  assert.equal(state.invoice, "invoice-id");
  assert.equal(state.scope, "external");
  assert.equal(state.interval, "week");
});

test("moving sections keeps filters and removes irrelevant detail selections", () => {
  const source = new URLSearchParams({
    from: "2026-12-01",
    product: "A & B/#",
    invoice: "id",
    payment: "QR",
    unknown: "discard",
  });
  const products = workspaceHref("/products", source);
  assert.equal(
    salesNavigation(new URL(products, "https://example.com").search).product,
    "A & B/#",
  );
  assert.ok(!products.includes("invoice="));
  const inventory = workspaceHref("/inventory/forecast", source);
  assert.equal(inventory, "/inventory/forecast?from=2026-12-01&payment=QR");
});

test("untrusted query values cannot change filter types or introduce invalid dates", () => {
  const state = salesNavigation(
    "from=2026-02-30&to=broken&hour=24&scope=admin&interval=year&comparison=bad&breakdown=bad",
  );
  assert.deepEqual(state, {
    from: "",
    to: "",
    hour: "",
    warehouse: "",
    payment: "",
    scope: "all",
    comparison: "previous",
    breakdown: "none",
    interval: "",
    product: "",
    invoice: "",
  });
  assert.equal(
    workspaceHref("/", "scope=all&comparison=previous&breakdown=none"),
    "/",
  );
});
