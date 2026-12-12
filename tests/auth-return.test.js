import test from "node:test";
import assert from "node:assert/strict";
import { safeReturnTo, signInHref } from "../lib/auth-return.mjs";

test("sign-in returns to workspace routes with filters and detail selections", () => {
  for (const route of [
    "/",
    "/products?product=AREPA%2F001&from=2026-12-01&to=2026-12-07",
    "/baskets",
    "/invoices?invoice=invoice-id",
    "/inventory",
    "/inventory/baselines",
    "/inventory/comparison",
    "/inventory/cash",
    "/inventory/forecast",
    "/inventory/orders",
    "/inventory/metrics",
    "/imports",
    "/connections",
    "/local",
    "/local/invoices?invoice=warehouse%7C100#detail",
  ]) {
    assert.equal(safeReturnTo(route), route);
    const login = new URL(signInHref(route), "https://example.test");
    assert.equal(login.pathname, "/signin");
    assert.equal(safeReturnTo(login.searchParams.get("returnTo")), route);
  }
});

test("return destinations reject external URLs, auth endpoints, and malformed paths", () => {
  for (const destination of [
    undefined,
    null,
    "",
    123,
    {},
    "https://evil.test/products",
    "//evil.test/products",
    "///evil.test/products",
    "/\\evil.test/products",
    "javascript:alert(1)",
    "data:text/html,example",
    "/\nevil.test",
    "/products\t",
    "/signin?returnTo=/products",
    "/auth/signout",
    "/products/../auth/signout",
    "/products/%2e%2e/auth/signout",
    "/%2f%2fevil.test",
    "/%5cevil.test",
    "/_next/static/example.js",
    "/inventory/unknown",
    "/unknown",
  ]) {
    assert.equal(safeReturnTo(destination), "/");
    assert.equal(signInHref(destination), "/signin");
  }
});

test("nested external-looking query values remain inside the selected workspace route", () => {
  const destination = "/products?product=https%3A%2F%2Fexample.test%2Fitem";
  assert.equal(safeReturnTo(destination), destination);
  assert.equal(
    new URL(safeReturnTo(destination), "https://example.test").origin,
    "https://example.test",
  );
});
