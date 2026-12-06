import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAuthBackend, sessionIdentity } from "./auth-helpers";
import { api, internal } from "../convex/_generated/api";
import { buildFacts } from "../lib/analytics.mjs";

const email = "summary@example.test",
  password = "A protected test password 483!";
beforeEach(() => {
  vi.stubEnv("AUTH_ALLOWED_EMAILS", email);
  vi.stubEnv("CONVEX_CLOUD_URL", "https://test.convex.cloud");
});
afterEach(() => vi.unstubAllEnvs());

async function setup() {
  const t = createAuthBackend();
  await t.mutation(internal.users.provisionOwner, { email, password });
  const login = await t.mutation(api.auth.signInWithUsernamePassword, {
    username: email,
    password,
  });
  if (login.status !== "complete") throw Error("Authentication failed");
  const owner = t.withIdentity(sessionIdentity(login.tokens));
  const businessId = await owner.mutation(api.businesses.create, {
    name: "Summary",
  });
  const invoices = [
    {
      key: "a",
      day: "2026-12-01",
      hour: "12",
      warehouse: "Central",
      payment: "Cash",
      internal: false,
      quantity: 0.5,
      net: "100000000",
      gross: "119000000",
      cost: "40000000",
    },
    {
      key: "b",
      day: "2026-12-01",
      hour: "12",
      warehouse: "North",
      payment: "Card",
      internal: false,
      quantity: 1,
      net: "200000000",
      gross: "238000000",
      cost: "100000000",
    },
    {
      key: "c",
      day: "2026-12-01",
      hour: "14",
      warehouse: "Central",
      payment: "Cash",
      internal: true,
      quantity: 2,
      net: "50000000",
      gross: "59500000",
      cost: "60000000",
    },
    {
      key: "d",
      day: "2026-12-02",
      hour: "12",
      warehouse: "Central",
      payment: "Card",
      internal: false,
      quantity: 0.25,
      net: "40000000",
      gross: "47600000",
      cost: "10000000",
    },
  ].map((row) => ({
    ...row,
    returned: 0,
    tax: (BigInt(row.gross) - BigInt(row.net)).toString(),
    profit: (BigInt(row.net) - BigInt(row.cost)).toString(),
    discount: "0",
    mixed: false,
    lines: [
      {
        ...row,
        code: "A",
        product: "Arepa",
        category: "Food",
        supplier: "Supplier",
        returned: 0,
        tax: (BigInt(row.gross) - BigInt(row.net)).toString(),
        profit: (BigInt(row.net) - BigInt(row.cost)).toString(),
        discount: "0",
      },
    ],
  }));
  await t.run(async (ctx) => {
    const generation = await ctx.db.insert("imports", {
      businessId,
      filename: "summary.xlsx",
      size: 1,
      objectKey: "summary",
      source: "upload",
      status: "published",
      createdAt: 1000,
    });
    await ctx.db.patch(businessId, { activeImportId: generation, revision: 1 });
    for (const row of invoices)
      await ctx.db.insert("invoiceSummaries", {
        businessId,
        generation,
        key: row.key,
        day: row.day,
        data: row,
      });
    const facts = buildFacts(invoices);
    for (let ordinal = 0; ordinal < facts.length; ordinal++)
      await ctx.db.insert("facts", {
        businessId,
        generation,
        ordinal,
        day: facts[ordinal].day,
        kind: facts[ordinal].kind,
        data: facts[ordinal],
      });
    await ctx.db.insert("gmailConnections", {
      businessId,
      email: "mail@example.test",
      status: "connected",
      query: "q",
      encryptedTokens: "do-not-return",
      lastSyncAt: 2000,
    });
    await ctx.db.insert("vendtyCoverage", {
      businessId,
      ranges: [{ from: "2026-12-01", to: "2026-12-02" }],
      updatedAt: 3000,
    });
  });
  return { t, owner, businessId };
}

test("breakdowns use the same filtered sales and preserve quantities, counts and exact money", async () => {
  const { owner, businessId } = await setup();
  const base = {
    businessId,
    from: "2026-12-01",
    to: "2026-12-02",
    scope: "external" as const,
  };
  const result = await owner.query(api.analytics.dashboard, {
    ...base,
    breakdown: "warehouse",
  });
  expect(
    result.breakdownRows?.map((row) => ({
      key: row.key,
      net: row.net,
      quantity: row.quantity,
      invoiceCount: row.invoiceCount,
    })),
  ).toEqual([
    { key: "North", net: "200000000", quantity: 1, invoiceCount: 1 },
    { key: "Central", net: "140000000", quantity: 0.75, invoiceCount: 2 },
  ]);
  expect(
    result.breakdownRows
      ?.reduce((sum, row) => sum + BigInt(row.net), 0n)
      .toString(),
  ).toBe(result.totals.net);
  const filtered = await owner.query(api.analytics.dashboard, {
    ...base,
    breakdown: "payment",
    warehouse: "Central",
    payment: "Cash",
    hour: "12",
    to: "2026-12-01",
  });
  expect(filtered.breakdownRows).toHaveLength(1);
  expect(filtered.breakdownRows?.[0]).toMatchObject({
    key: "Cash",
    label: "Cash",
    net: "100000000",
    gross: "119000000",
    profit: "60000000",
    quantity: 0.5,
    invoiceCount: 1,
  });
  expect(
    (await owner.query(api.analytics.dashboard, base)).breakdownRows,
  ).toBeUndefined();
});

test("freshness exposes successful source times separately from import creation and requires ownership", async () => {
  const { t, owner, businessId } = await setup();
  const args = {
    businessId,
    from: "2026-12-01",
    to: "2026-12-02",
    includeCoverage: true,
  };
  const result = await owner.query(api.analytics.dashboard, args);
  expect(result.freshness).toEqual({
    gmailLastSyncAt: 2000,
    gmailStatus: "connected",
    salesThrough: Date.parse("2026-12-03T00:00:00-05:00"),
    salesCoverageUpdatedAt: 3000,
    salesImportCreatedAt: 1000,
    salesSource: "upload",
  });
  expect(JSON.stringify(result)).not.toContain("do-not-return");
  await expect(t.query(api.analytics.dashboard, args)).rejects.toThrow();
  const foreignBusiness = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert("users", {
      email: "other@example.test",
    });
    return ctx.db.insert("businesses", {
      ownerId,
      name: "Other",
      timezone: "America/Bogota",
      revision: 0,
    });
  });
  await expect(
    owner.query(api.analytics.dashboard, {
      ...args,
      businessId: foreignBusiness,
    }),
  ).rejects.toThrow();
});
