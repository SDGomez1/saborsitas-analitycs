import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAuthBackend, sessionIdentity } from "./auth-helpers";
import { api, internal } from "../convex/_generated/api";
import { readSnapshot } from "../convex/aws";
import { localTime } from "../lib/inventory-stock.mjs";
import { addDays } from "../lib/vendty-schedule.mjs";

vi.mock("../convex/aws", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../convex/aws")>()),
  readSnapshot: vi.fn(),
}));

const email = "forecast@example.test";
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-30T05:30:00Z"));
  vi.stubEnv("S3_PREFIX", "");
  vi.stubEnv("AUTH_ALLOWED_EMAILS", email);
  vi.stubEnv("CONVEX_CLOUD_URL", "https://test.convex.cloud");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

async function setup() {
  const t = createAuthBackend();
  const password = "A protected test password 483!";
  await t.mutation(internal.users.provisionOwner, { email, password });
  const login = await t.mutation(api.auth.signInWithUsernamePassword, {
    username: email,
    password,
  });
  if (login.status !== "complete") throw Error("Authentication failed");
  const owner = t.withIdentity(sessionIdentity(login.tokens));
  const businessId = await owner.mutation(api.businesses.create, {
    name: "Forecast",
  });
  const invoices = Array.from({ length: 60 }, (_, i) => ({
    day: addDays("2026-10-01", i),
    hour: "12",
    warehouse: "Local",
    internal: false,
    lines: [
      {
        code: "AAG_01",
        product: "Arepa Diva",
        category: "ALIMENTOS",
        quantity: 2,
      },
    ],
  }));
  const facts = invoices.map((invoice) => ({
    ...invoice,
    kind: "product",
    key: "AAG_01",
    label: "Arepa Diva",
    quantity: 2,
    returned: 0,
    cost: "0",
  }));
  const snapshot = { version: 1, invoices, facts };
  vi.mocked(readSnapshot).mockResolvedValue(
    Buffer.from(JSON.stringify(snapshot)),
  );
  await t.run(async (ctx) => {
    const business = await ctx.db.get(businessId);
    await ctx.db.patch(businessId, {
      revision: 1,
      from: "2026-10-01",
      to: "2026-11-29",
      snapshotKey: `snapshots/${businessId}/full.json`,
      snapshotVersion: "v1",
    });
    await ctx.db.insert("inventorySettings", {
      businessId,
      warehouse: "Local",
      targetDays: 3,
      enabled: false,
      salesThrough: localTime("2026-11-30"),
    });
    await ctx.db.insert("vendtyCoverage", {
      businessId,
      ranges: [{ from: "2026-10-01", to: "2026-11-29" }],
      updatedAt: Date.now(),
    });
    await ctx.db.insert("gmailConnections", {
      businessId,
      email,
      status: "connected",
      query: "q",
      encryptedTokens: "secret",
      lastSyncAt: Date.now(),
    });
    await ctx.db.insert("vendtyConnections", {
      businessId,
      email,
      encryptedCredentials: "secret",
      enabled: false,
      hourLocal: 0,
      lookbackDays: 2,
      nextRunAt: Date.now(),
      revision: 1,
    });
    await ctx.db.insert("inventoryEvents", {
      businessId,
      warehouse: "Local",
      code: "AAG_01",
      kind: "count",
      quantity: 1,
      at: localTime("2026-11-30"),
      reason: "Physical count",
      requestId: "count-0000000001",
      createdAt: Date.now(),
      userId: business!.ownerId,
    });
  });
  return { t, owner, businessId, snapshot };
}

test.each([undefined, 1])("forecast for %s days uses the entire archive with no hot sales rows or database writes", async (days) => {
  const { t, owner, businessId } = await setup();
  const before = await t.run(async (ctx) => ({
    business: await ctx.db.get(businessId),
    events: await ctx.db.query("inventoryEvents").collect(),
    settings: await ctx.db.query("inventorySettings").collect(),
  }));
  const result = await owner.action(api.inventoryForecast.calculate, {
    businessId,
    ...(days === undefined ? {} : { days }),
  });
  expect(result).toMatchObject({
    from: "2026-10-01",
    to: "2026-11-29",
    days: days ?? 3,
    totalSuggested: days === 1 ? 1 : 5,
    revision: 1,
  });
  expect(result.until - result.through).toBe((days ?? 3) * 86400000);
  expect(result.products[0].projection.demand).toBe((days ?? 3) * 2);
  expect(result.products[0].projection.observedDays).toBe(60);
  expect(readSnapshot).toHaveBeenCalledExactlyOnceWith(
    `snapshots/${businessId}/full.json`,
    "v1",
    100 * 1024 * 1024,
  );
  const after = await t.run(async (ctx) => ({
    business: await ctx.db.get(businessId),
    events: await ctx.db.query("inventoryEvents").collect(),
    settings: await ctx.db.query("inventorySettings").collect(),
  }));
  expect(after).toEqual(before);
  expect(await t.run((ctx) => ctx.db.query("facts").collect())).toEqual([]);
  const context = await owner.query(internal.inventory.forecastContext, {
    businessId,
  });
  expect(JSON.stringify(context)).not.toContain("secret");
});

test("authorization happens before archive access, including foreign businesses", async () => {
  const { t, owner, businessId } = await setup();
  await expect(
    t.action(api.inventoryForecast.calculate, { businessId }),
  ).rejects.toThrow();
  const foreignId = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {
      email: "other@example.test",
    });
    return ctx.db.insert("businesses", {
      name: "Other",
      ownerId: userId,
      timezone: "America/Bogota",
      revision: 0,
    });
  });
  await expect(
    owner.action(api.inventoryForecast.calculate, { businessId: foreignId }),
  ).rejects.toThrow();
  expect(readSnapshot).not.toHaveBeenCalled();
});

test("horizon validation and snapshot ownership fail before downloading", async () => {
  const { t, owner, businessId } = await setup();
  for (const days of [0, -1, 91, 1.5])
    await expect(
      owner.action(api.inventoryForecast.calculate, { businessId, days }),
    ).rejects.toThrow("1 y 90");
  await t.run((ctx) =>
    ctx.db.patch(businessId, {
      snapshotKey: "snapshots/other-business/full.json",
    }),
  );
  await expect(
    owner.action(api.inventoryForecast.calculate, { businessId }),
  ).rejects.toThrow("revisión histórica");
  expect(readSnapshot).not.toHaveBeenCalled();
});

test("missing and malformed archives fail explicitly without a partial recent-history forecast", async () => {
  const { t, owner, businessId } = await setup();
  vi.mocked(readSnapshot).mockResolvedValueOnce(
    Buffer.from(JSON.stringify({ version: 2, invoices: [], facts: [] })),
  );
  await expect(
    owner.action(api.inventoryForecast.calculate, { businessId }),
  ).rejects.toThrow("formato");
  await t.run((ctx) =>
    ctx.db.patch(businessId, { snapshotVersion: undefined }),
  );
  await expect(
    owner.action(api.inventoryForecast.calculate, { businessId }),
  ).rejects.toThrow("archivo histórico");
});

test("new sales revisions, inventory edits and revoked access during download invalidate results", async () => {
  for (const change of ["revision", "inventory", "access"]) {
    const { t, owner, businessId, snapshot } = await setup();
    vi.mocked(readSnapshot).mockImplementationOnce(async () => {
      if (change === "access") vi.stubEnv("AUTH_ALLOWED_EMAILS", "");
      else
        await t.run(async (ctx) => {
          if (change === "revision")
            await ctx.db.patch(businessId, { revision: 2 });
          else {
            const event = await ctx.db.query("inventoryEvents").first();
            await ctx.db.patch(event!._id, { quantity: 9 });
          }
        });
      return Buffer.from(JSON.stringify(snapshot));
    });
    await expect(
      owner.action(api.inventoryForecast.calculate, { businessId }),
    ).rejects.toThrow(
      change === "access" ? "Acceso no autorizado" : "datos cambiaron",
    );
  }
});

test("stale production inputs retain calculated stock without changing inventory", async () => {
  const { t, owner, businessId } = await setup();
  await t.run(async (ctx) => {
    const gmail = await ctx.db.query("gmailConnections").first();
    await ctx.db.patch(gmail!._id, { status: "syncing" });
  });
  const result = await owner.action(api.inventoryForecast.calculate, {
    businessId,
  });
  expect(result.products[0].projection.demand).toBe(6);
  expect(result.products[0].suggested).toBe(5);
  expect(result.products[0].available).toBe(1);
  expect(result.products[0].stockUsed).toBe(1);
  expect(result.products[0].stockAssumedZero).toBe(false);
  expect(result.blockedCount).toBe(0);
  expect(result.assumedStockCount).toBe(0);
  const event = await t.run((ctx) => ctx.db.query("inventoryEvents").first());
  expect(event?.quantity).toBe(1);
});
