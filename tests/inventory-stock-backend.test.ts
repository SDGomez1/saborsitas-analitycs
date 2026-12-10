import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAuthBackend, sessionIdentity } from "./auth-helpers";
import { api, internal } from "../convex/_generated/api";
import { confirmVendtyCoverage } from "../convex/vendty";
import { localTime } from "../lib/inventory-stock.mjs";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-12-04T21:15:00Z"));
  vi.stubEnv("AUTH_ALLOWED_EMAILS", "inventory@example.test");
  vi.stubEnv("CONVEX_CLOUD_URL", "https://test.convex.cloud");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function setup() {
  const t = createAuthBackend();
  const email = "inventory@example.test",
    password = "A protected test password 483!";
  await t.mutation(internal.users.provisionOwner, { email, password });
  const login = await t.mutation(api.auth.signInWithUsernamePassword, {
    username: email,
    password,
  });
  if (login.status !== "complete") throw Error("Sign-in failed");
  const owner = t.withIdentity(sessionIdentity(login.tokens));
  const businessId = await owner.mutation(api.businesses.create, {
    name: "Inventory",
  });
  await owner.mutation(api.inventory.configure, {
    businessId,
    warehouse: "Local",
    targetDays: 3,
    enabled: false,
  });
  return { t, owner, businessId };
}

test("December 7 closing inventory is owned, report-matched, idempotent and subtracts only subsequent movements", async () => {
  vi.setSystemTime(new Date("2026-12-08T21:15:00Z"));
  const { t, owner, businessId } = await setup();
  await t.run(async (ctx) => {
    const generation = await ctx.db.insert("imports", {
      businessId,
      filename: "sales.xlsx",
      size: 1,
      objectKey: "key",
      source: "upload",
      status: "published",
      createdAt: Date.now(),
    });
    await ctx.db.patch(businessId, { activeImportId: generation });
    const settings = await ctx.db.query("inventorySettings").first();
    await ctx.db.patch(settings!._id, {
      salesThrough: localTime("2026-12-08", "15"),
    });
    await ctx.db.insert("gmailConnections", {
      businessId,
      email: "mail@example.test",
      status: "connected",
      query: "q",
      encryptedTokens: "x",
      lastSyncAt: localTime("2026-12-08", "15"),
    });
    for (const [index, [day, quantity, warehouse, key, label]] of [
      ["2026-12-07", 9, "Local", "A", "La Diva"],
      ["2026-12-08", 1, "Local", "A", "La Diva"],
      ["2026-12-06", 1, "Other", "T", "La Tóxica"],
    ].entries()) {
      await ctx.db.insert("facts", {
        businessId,
        generation,
        ordinal: index,
        day: String(day),
        kind: "product",
        data: {
          kind: "product",
          key,
          label,
          warehouse,
          day,
          hour: "12",
          quantity,
          returned: 0,
          cost: "0",
        },
      });
    }
  });
  await expect(
    t.mutation(api.inventory.applyOpeningInventory, { businessId }),
  ).rejects.toThrow();
  await expect(
    t.query(api.inventory.openingPreview, { businessId }),
  ).rejects.toThrow();
  const preview = await owner.query(api.inventory.openingPreview, {
    businessId,
  });
  expect(preview.filter((row: any) => row.product)).toHaveLength(1);
  expect(
    await owner.mutation(api.inventory.applyOpeningInventory, { businessId }),
  ).toBe(1);
  expect(
    await owner.mutation(api.inventory.applyOpeningInventory, { businessId }),
  ).toBe(0);
  const data = await owner.query(api.inventory.dashboard, {
    businessId,
    refresh: 0,
  });
  expect(
    data.stock?.products.find((row: any) => row.code === "A"),
  ).toMatchObject({
    available: 6,
    sold: 1,
    count: { quantity: 7, at: localTime("2026-12-08") },
  });
  vi.setSystemTime(new Date("2026-12-09T21:15:00Z"));
  await t.run(async ctx => {
    const settings = await ctx.db.query("inventorySettings").first();
    const gmail = await ctx.db.query("gmailConnections").first();
    await ctx.db.patch(settings!._id, {salesThrough:localTime("2026-12-09", "15")});
    await ctx.db.patch(gmail!._id, {lastSyncAt:localTime("2026-12-09", "15")});
  });
  await owner.mutation(api.inventory.recordEvent, {
    businessId,
    code: "A",
    kind: "count",
    quantity: 7,
    day: "2026-12-09",
    reason: "Nuevo conteo",
    requestId: "newer-count-00001",
  });
  await owner.mutation(api.inventory.applyOpeningInventory, { businessId });
  expect(
    (
      await owner.query(api.inventory.dashboard, { businessId, refresh: 1 })
    ).stock?.products.find((row: any) => row.code === "A")?.available,
  ).toBe(7);
});

test("counted products keep their catalog names without recent sales", async () => {
  const {t, owner, businessId} = await setup();
  await t.run(async ctx => {
    const generation = await ctx.db.insert("imports", {businessId, filename:"sales.xlsx", size:1, objectKey:"key", source:"upload", status:"published", createdAt:Date.now()});
    await ctx.db.patch(businessId, {activeImportId:generation});
    const settings = await ctx.db.query("inventorySettings").first();
    await ctx.db.patch(settings!._id, {salesThrough:localTime("2026-12-04", "15")});
    for (const [ordinal, warehouse, label] of [[0, "Other", "Other product"], [1, "Local", "La Luchona"]] as const)
      await ctx.db.insert("facts", {businessId, generation, ordinal, day:"2026-08-27", kind:"product", data:{kind:"product", key:"aag_05", label, warehouse, day:"2026-08-27", hour:"12", quantity:4, returned:0, cost:"0"}});
  });
  await owner.mutation(api.inventory.recordEvent, {businessId, code:"aag_05", kind:"count", quantity:3, day:"2026-12-04", reason:"Physical count", requestId:"luchona-count-001"});
  const data = await owner.query(api.inventory.dashboard, {businessId, refresh:0});
  expect(data.stock?.products.find(row => row.code === "aag_05")).toMatchObject({name:"La Luchona", available:3, sold:0});
});

test("inventory writes require ownership and reject duplicate counts, invalid values and stale mappings", async () => {
  const { t, owner, businessId } = await setup();
  const event = {
    businessId,
    code: "A",
    kind: "count" as const,
    quantity: 10,
    day: "2026-12-01",
    reason: "Opening",
    requestId: "opening-count-0001",
  };
  const id = await owner.mutation(api.inventory.recordEvent, event);
  expect(await owner.mutation(api.inventory.recordEvent, event)).toBe(id);
  await expect(t.mutation(api.inventory.recordEvent, event)).rejects.toThrow();
  await expect(
    t.query(api.inventory.dashboard, { businessId, refresh: 0 }),
  ).rejects.toThrow();
  await expect(
    owner.mutation(api.inventory.recordEvent, { ...event, quantity: 11 }),
  ).rejects.toThrow("otros datos");
  await expect(
    owner.mutation(api.inventory.recordEvent, {
      ...event,
      requestId: "opening-count-0002",
    }),
  ).rejects.toThrow("Ya existe");
  await expect(
    owner.mutation(api.inventory.recordEvent, { ...event, day: "2026-02-30" }),
  ).rejects.toThrow("fecha");
  await expect(
    owner.mutation(api.inventory.recordEvent, { ...event, quantity: -1 }),
  ).rejects.toThrow();
  const mapping = {
    businessId,
    name: "Caja",
    options: "",
    components: [{ code: "A", units: 6 }],
    revision: 0,
  };
  await owner.mutation(api.inventory.saveMapping, mapping);
  await expect(
    owner.mutation(api.inventory.saveMapping, mapping),
  ).rejects.toThrow("cambió");
  await expect(
    owner.mutation(api.inventory.saveMapping, {
      ...mapping,
      revision: 1,
      components: [{ code: "A", units: 0 }],
    }),
  ).rejects.toThrow();
  await expect(
    owner.mutation(api.inventory.configure, {
      businessId,
      warehouse: "Other",
      targetDays: 3,
      enabled: false,
    }),
  ).rejects.toThrow("reasignar");
});

test("stock follows only the active sales generation independently of the Gmail cutoff", async () => {
  const { t, owner, businessId } = await setup();
  await owner.mutation(api.inventory.recordEvent, {
    businessId,
    code: "A",
    kind: "count",
    quantity: 20,
    day: "2026-12-01",
    reason: "Opening",
    requestId: "opening-count-0001",
  });
  const generations = await t.run(async (ctx) => {
    const settings = await ctx.db.query("inventorySettings").first();
    await ctx.db.patch(settings!._id, {
      salesThrough: localTime("2026-12-04", "16"),
    });
    await ctx.db.insert("gmailConnections", {
      businessId,
      email: "mail@example.test",
      status: "connected",
      query: "q",
      encryptedTokens: "x",
      lastSyncAt: localTime("2026-12-04", "15"),
    });
    await ctx.db.insert("vendtyCoverage", {
      businessId,
      ranges: [{ from: "2026-10-01", to: "2026-12-03" }],
      updatedAt: Date.now(),
    });
    const ids = [];
    for (const quantity of [3, 7]) {
      const generation = await ctx.db.insert("imports", {
        businessId,
        filename: "sales.xlsx",
        size: 1,
        objectKey: "key",
        source: "upload",
        status: "published",
        createdAt: Date.now(),
      });
      await ctx.db.insert("facts", {
        businessId,
        generation,
        ordinal: 0,
        day: "2026-12-04",
        kind: "product",
        data: {
          kind: "product",
          key: "A",
          label: "Arepa",
          warehouse: "Local",
          day: "2026-12-04",
          hour: "14",
          quantity,
          returned: 0,
          cost: "0",
        },
      });
      ids.push(generation);
    }
    await ctx.db.patch(businessId, { activeImportId: ids[0] });
    return ids;
  });
  const first = await owner.query(api.inventory.dashboard, {
    businessId,
    refresh: 0,
  });
  expect(first.through).toBe(localTime("2026-12-04", "16"));
  expect(first.stock?.products[0].available).toBe(17);
  await t.run((ctx) =>
    ctx.db.patch(businessId, { activeImportId: generations[1] }),
  );
  expect(
    (await owner.query(api.inventory.dashboard, { businessId, refresh: 1 }))
      .stock?.products[0].available,
  ).toBe(13);
  await t.run(async (ctx) => {
    const settings = await ctx.db.query("inventorySettings").first();
    await ctx.db.patch(settings!._id, { salesThrough: undefined });
  });
  const historical = await owner.query(api.inventory.dashboard, {
    businessId,
    refresh: 2,
  });
  expect(historical.through).toBe(localTime("2026-12-04"));
  expect(historical.stock?.products[0].available).toBe(20);
  await t.run(async (ctx) => {
    const gmail = await ctx.db.query("gmailConnections").first();
    await ctx.db.patch(gmail!._id, {
      lastSyncAt: undefined,
      status: "syncing",
    });
  });
  const pending = await owner.query(api.inventory.dashboard, {
    businessId,
    refresh: 3,
  });
  expect(pending.purchasesPending).toBe(true);
  expect(pending.stale).toBe(true);
  expect(pending.stock?.products[0].available).toBe(20);
  expect(pending.stock?.products[0].suggested).toBe(null);
});

test("coordinated sync is idempotent and a current-day report never claims full-day coverage", async () => {
  const { t, owner, businessId } = await setup();
  await t.run(async (ctx) => {
    await ctx.db.insert("vendtyConnections", {
      businessId,
      email: "mail@example.test",
      encryptedCredentials: "x",
      enabled: false,
      hourLocal: 6,
      lookbackDays: 3,
      nextRunAt: Date.now(),
      revision: 1,
      coverageStart: "2026-11-01",
    });
    await ctx.db.insert("vendtyCoverage", {
      businessId,
      ranges: [{ from: "2026-11-01", to: "2026-12-03" }],
      updatedAt: Date.now(),
    });
  });
  expect(await owner.mutation(api.inventory.sync, { businessId })).toBe(
    "queued",
  );
  expect(await owner.mutation(api.inventory.sync, { businessId })).toBe(
    "running",
  );
  await t.run(async (ctx) => {
    const runs = await ctx.db.query("vendtyRuns").collect();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ from: "2026-12-03", to: "2026-12-04" });
    const importId = await ctx.db.insert("imports", {
      businessId,
      filename: "sales.xlsx",
      size: 1,
      objectKey: "key",
      source: "vendty",
      status: "published",
      createdAt: Date.now(),
    });
    await ctx.db.patch(runs[0]._id, { importId, status: "completed" });
    await confirmVendtyCoverage(ctx, importId);
    const coverage = await ctx.db.query("vendtyCoverage").first();
    expect(coverage?.ranges).toEqual([
      { from: "2026-11-01", to: "2026-12-03" },
    ]);
    expect(
      (await ctx.db.query("inventorySettings").first())?.salesThrough,
    ).toBe(localTime("2026-12-04", "16"));
  });
});

test.each(["upload", "gmail", "vendty"])("published %s sales advance daily stock without new purchases or sync markers", async (source) => {
  vi.setSystemTime(new Date("2026-12-10T21:15:00Z"));
  const { t, owner, businessId } = await setup();
  await owner.mutation(api.inventory.recordEvent, {
    businessId,
    code: "A",
    kind: "count",
    quantity: 20,
    day: "2026-12-07",
    reason: "Opening",
    requestId: "daily-count-00001",
  });
  const generation = await t.run(async (ctx) => {
    const settings = await ctx.db.query("inventorySettings").first();
    await ctx.db.patch(settings!._id, { salesThrough: localTime("2026-12-08", "15") });
    await ctx.db.insert("gmailConnections", {
      businessId,
      email: "mail@example.test",
      status: "connected",
      query: "q",
      encryptedTokens: "x",
      lastSyncAt: localTime("2026-12-07", "15"),
    });
    await ctx.db.insert("vendtyCoverage", {
      businessId,
      ranges: [{ from: "2026-12-07", to: "2026-12-07" }],
      updatedAt: localTime("2026-12-08"),
    });
    const generation = await ctx.db.insert("imports", {
      businessId, filename: "sales.xlsx", size: 1, objectKey: "key",
      source, status: "published", createdAt: Date.now(),
      from: "2026-12-07", to: "2026-12-09",
    });
    await ctx.db.patch(businessId, {
      activeImportId: generation, latestImportId: generation,
      from: "2026-12-07", to: "2026-12-09",
    });
    for (const [ordinal, day, quantity] of [
      [0, "2026-12-07", 2], [1, "2026-12-08", 3], [2, "2026-12-09", 4],
    ] as const)
      await ctx.db.insert("facts", {
        businessId, generation, ordinal, day, kind: "product",
        data: { kind: "product", key: "A", label: "Arepa", warehouse: "Local", day, hour: "23", quantity, returned: 0, cost: "0" },
      });
    return generation;
  });
  const daily = await owner.query(api.inventory.dashboard, { businessId, refresh: 0 });
  expect(daily.through).toBe(localTime("2026-12-10"));
  expect(daily.stock?.products[0]).toMatchObject({ available: 11, sold: 9, received: 0, reliable: false });
  expect(daily.stock?.products[0].gaps).not.toHaveLength(0);
  expect((await owner.query(internal.inventory.forecastContext, { businessId })).through).toBe(daily.through);
  await t.run(async (ctx) => {
    const settings = await ctx.db.query("inventorySettings").first();
    expect(settings?.salesThrough).toBe(localTime("2026-12-08", "15"));
    await ctx.db.patch(settings!._id, { salesThrough: undefined });
  });
  expect((await owner.query(api.inventory.dashboard, { businessId, refresh: 1 })).stock?.products[0].available).toBe(11);
  await t.run(async (ctx) => {
    await ctx.db.insert("imports", {
      businessId, filename: "pending.xlsx", size: 1, objectKey: "pending",
      source, status: "processing", createdAt: Date.now(), to: "2026-12-10",
    });
    const gmail = await ctx.db.query("gmailConnections").first();
    await ctx.db.patch(gmail!._id, { lastSyncAt: undefined, status: "syncing" });
  });
  const pending = await owner.query(api.inventory.dashboard, { businessId, refresh: 2 });
  expect(pending.through).toBe(daily.through);
  expect(pending.purchasesPending).toBe(true);
  expect(pending.stock?.products[0].available).toBe(11);
  await t.run(async (ctx) => {
    await ctx.db.patch(generation, { to: "2026-12-10" });
    await ctx.db.patch(businessId, { to: "2026-12-10" });
    await ctx.db.insert("facts", {
      businessId, generation, ordinal: 3, day: "2026-12-10", kind: "product",
      data: { kind: "product", key: "A", label: "Arepa", warehouse: "Local", day: "2026-12-10", hour: "16", quantity: 1, returned: 0, cost: "0" },
    });
  });
  const today = await owner.query(api.inventory.dashboard, { businessId, refresh: 3 });
  expect(today.through).toBe(await t.run(async (ctx) => (await ctx.db.get(generation))!.createdAt));
  expect(today.stock?.products[0].available).toBe(10);
  vi.setSystemTime(new Date("2026-12-10T22:15:00Z"));
  expect((await owner.query(api.inventory.dashboard, { businessId, refresh: 4 })).through).toBe(today.through);
});

test("opening catalog skips repeated sales without losing aliases or ambiguous codes", async () => {
  const { t, owner, businessId } = await setup();
  await t.run(async (ctx) => {
    const generation = await ctx.db.insert("imports", {
      businessId,
      filename: "history.xlsx",
      size: 1,
      objectKey: "key",
      source: "upload",
      status: "published",
      createdAt: Date.now(),
    });
    await ctx.db.patch(businessId, { activeImportId: generation });
    for (let ordinal = 0; ordinal < 12001; ordinal++) {
      await ctx.db.insert("facts", {
        businessId,
        generation,
        ordinal,
        day: "2026-11-01",
        kind: "product",
        data: { key: "A", label: "La Diva", warehouse: "Local" },
      });
    }
    for (const [key, label, warehouse] of [
      ["A", "Diva", "Local"],
      ["B", "La Diva", "Local"],
      ["C", "La Tóxica", "Other"],
      ["D", "La Tóxica", "Local"],
    ])
      await ctx.db.insert("facts", {
        businessId,
        generation,
        ordinal: 12002,
        day: "2026-11-01",
        kind: "product",
        data: { key, label, warehouse },
      });
  });
  const rows = await owner.query(api.inventory.openingPreview, { businessId });
  expect(rows.find((row: any) => row.name === "Diva")?.status).toBe(
    "ambiguous",
  );
  expect(rows.find((row: any) => row.name === "Tóxica")?.product?.code).toBe(
    "D",
  );
}, 15000);
