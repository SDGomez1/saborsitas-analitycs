import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAuthBackend, seedBusiness, sessionIdentity } from "./auth-helpers";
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
  const businessId = await seedBusiness(owner, "Inventory");
  await owner.mutation(api.inventory.configure, {
    businessId,
    warehouse: "Local",
    targetDays: 3,
    enabled: false,
  });
  return { t, owner, businessId };
}

test("historical comparison is owned, reads movements since each prior baseline and preserves inventory", async () => {
  vi.setSystemTime(new Date("2026-12-11T21:15:00Z"));
  const { t, owner, businessId } = await setup();
  await t.run(async (ctx) => {
    const business = await ctx.db.get(businessId);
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
      salesThrough: localTime("2026-12-11"),
    });
    await ctx.db.insert("gmailConnections", {
      businessId,
      email: "mail@example.test",
      status: "connected",
      query: "q",
      encryptedTokens: "x",
      lastSyncAt: localTime("2026-12-10"),
    });
    await ctx.db.insert("vendtyCoverage", {
      businessId,
      ranges: [{ from: "2026-10-01", to: "2026-12-10" }],
      updatedAt: Date.now(),
    });
    for (const [day, quantity] of [
      ["2026-10-01", 10],
      ["2026-12-08", 7],
      ["2026-12-10", 2],
    ] as const)
      await ctx.db.insert("inventoryEvents", {
        businessId,
        code: "A",
        kind: "count",
        warehouse: "Local",
        quantity,
        at: localTime(day),
        reason: "Physical count",
        requestId: `count-${day}`,
        createdAt: Date.now(),
        userId: business!.ownerId,
      });
    await ctx.db.insert("inventoryEvents", {
      businessId,
      code: "B",
      kind: "count",
      warehouse: "Local",
      quantity: 0,
      at: localTime("2026-12-10"),
      reason: "First count",
      requestId: "first-count-B",
      createdAt: Date.now(),
      userId: business!.ownerId,
    });
    for (const [ordinal, day, quantity, warehouse, key, label] of [
      [0, "2026-10-02", 2, "Local", "A", "Arepa Diva"],
      [1, "2026-12-08", 2, "Local", "A", "Arepa Diva"],
      [2, "2026-12-09", 1, "Local", "A", "Arepa Diva"],
      [3, "2026-12-10", 100, "Local", "A", "Arepa Diva"],
      [4, "2026-12-09", 100, "Other", "A", "Other"],
      [5, "2026-09-01", 1, "Local", "B", "Bebida"],
    ] as const)
      await ctx.db.insert("facts", {
        businessId,
        generation,
        ordinal,
        day,
        kind: "product",
        data: {
          kind: "product",
          key,
          label,
          warehouse,
          day,
          hour: "00",
          quantity,
          returned: 0,
          cost: "0",
        },
      });
  });
  const before = await t.run((ctx) =>
    ctx.db.query("inventoryEvents").collect(),
  );
  await expect(
    t.query(api.inventory.comparison, { businessId }),
  ).rejects.toThrow();
  const latest = await owner.query(api.inventory.comparison, { businessId });
  expect(latest.at).toBe(localTime("2026-12-10"));
  expect(latest.baselines).toEqual([
    localTime("2026-12-10"),
    localTime("2026-12-08"),
    localTime("2026-10-01"),
  ]);
  expect(latest.rows.find((row) => row.code === "A")).toMatchObject({
    expected: 4,
    actual: 2,
    difference: -2,
    sold: 3,
    issues: [],
  });
  expect(latest.rows.find((row) => row.code === "B")).toMatchObject({
    name: "Bebida",
    expected: null,
    actual: 0,
    difference: null,
    issues: ["Sin conteo anterior"],
  });
  const historical = await owner.query(api.inventory.comparison, {
    businessId,
    at: localTime("2026-12-08"),
  });
  expect(historical.rows[0]).toMatchObject({
    expected: 8,
    actual: 7,
    difference: -1,
  });
  const first = await owner.query(api.inventory.comparison, {
    businessId,
    at: localTime("2026-10-01"),
  });
  expect(first.rows[0].difference).toBeNull();
  await expect(
    owner.query(api.inventory.comparison, {
      businessId,
      at: localTime("2026-12-09"),
    }),
  ).rejects.toThrow("Selecciona un conteo registrado");
  const foreignId = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert("users", {
      email: "other@example.test",
    });
    return ctx.db.insert("businesses", {
      name: "Other",
      timezone: "America/Bogota",
      ownerId,
      revision: 0,
    });
  });
  await expect(
    owner.query(api.inventory.comparison, { businessId: foreignId }),
  ).rejects.toThrow("Negocio no autorizado");
  expect(
    await t.run((ctx) => ctx.db.query("inventoryEvents").collect()),
  ).toEqual(before);
});

test("comparison returns an empty state when no physical counts exist", async () => {
  const { owner, businessId } = await setup();
  expect(await owner.query(api.inventory.comparison, { businessId })).toEqual({
    warehouse: "Local",
    baselines: [],
    at: null,
    rows: [],
  });
});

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
  const base = await owner.query(api.inventory.baselines, { businessId });
  expect(base?.catalog).toEqual([{ code: "A", name: "La Diva" }]);
  expect(base?.counts).toMatchObject([
    { code: "A", day: "2026-12-08", quantity: 7 },
  ]);
  await owner.mutation(api.inventory.saveBaseline, {
    businessId,
    day: "2026-12-08",
    create: false,
    changes: [{ code: "A", previous: 7, quantity: 10 }],
  });
  expect(
    await owner.mutation(api.inventory.applyOpeningInventory, { businessId }),
  ).toBe(0);
  expect(
    (
      await owner.query(api.inventory.dashboard, { businessId, refresh: 1 })
    ).stock?.products.find((row) => row.code === "A")?.available,
  ).toBe(9);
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

test("base inventories save multiple counts and correct stock without changing adjustments or other dates", async () => {
  const { t, owner, businessId } = await setup();
  const day = "2026-12-02";
  const earlier = {
    businessId,
    day: "2026-12-01",
    code: "A",
    kind: "count" as const,
    quantity: 6,
    reason: "Inicial",
    requestId: "first-count-0001",
  };
  await owner.mutation(api.inventory.recordEvent, earlier);
  await owner.mutation(api.inventory.recordEvent, {
    ...earlier,
    day,
    kind: "adjustment",
    quantity: -1,
    requestId: "adjustment-00001",
  });
  await t.run(async (ctx) => {
    const settings = await ctx.db.query("inventorySettings").first();
    await ctx.db.patch(settings!._id, {
      salesThrough: localTime("2026-12-04"),
    });
  });
  await owner.mutation(api.inventory.saveBaseline, {
    businessId,
    day,
    create: true,
    changes: [
      { code: "A", previous: null, quantity: 8 },
      { code: "B", previous: null, quantity: 0 },
    ],
  });
  await owner.mutation(api.inventory.saveBaseline, {
    businessId,
    day,
    create: false,
    changes: [
      { code: "A", previous: 8, quantity: 9.25 },
      { code: "C", previous: null, quantity: 2 },
    ],
  });
  const data = await owner.query(api.inventory.baselines, { businessId });
  expect(data?.counts).toMatchObject([
    { day: earlier.day, code: "A", quantity: 6 },
    { day, code: "A", quantity: 9.25 },
    { day, code: "B", quantity: 0 },
    { day, code: "C", quantity: 2 },
  ]);
  const stock = await owner.query(api.inventory.dashboard, {
    businessId,
    refresh: 0,
  });
  expect(stock.stock?.products.find((row) => row.code === "A")).toMatchObject({
    available: 8.25,
    adjustments: -1,
  });
  const comparison = await owner.query(api.inventory.comparison, {
    businessId,
  });
  expect(comparison.rows.find((row) => row.code === "A")).toMatchObject({
    actual: 9.25,
    previous: { quantity: 6 },
  });
});

test("base inventories reject unauthorized, duplicate, invalid and stale writes atomically", async () => {
  const { t, owner, businessId } = await setup();
  const row = { code: "A", previous: null, quantity: 2 };
  const args = { businessId, day: "2026-12-02", create: true, changes: [row] };
  await expect(
    t.query(api.inventory.baselines, { businessId }),
  ).rejects.toThrow();
  await expect(t.mutation(api.inventory.saveBaseline, args)).rejects.toThrow();
  for (const invalid of [
    { day: "2026-02-30" },
    { day: "2026-12-05" },
    { changes: [] },
    { changes: [row, row] },
    { changes: [{ ...row, code: " " }] },
    { changes: [{ ...row, quantity: -1 }] },
    { changes: [{ ...row, quantity: 0.0000001 }] },
  ]) {
    await expect(
      owner.mutation(api.inventory.saveBaseline, { ...args, ...invalid }),
    ).rejects.toThrow();
  }
  await owner.mutation(api.inventory.saveBaseline, args);
  await expect(
    owner.mutation(api.inventory.saveBaseline, args),
  ).rejects.toThrow("Ya existe");
  await expect(
    owner.mutation(api.inventory.saveBaseline, {
      ...args,
      create: false,
      changes: [
        { ...row, code: "B" },
        { ...row, previous: 1, quantity: 4 },
      ],
    }),
  ).rejects.toThrow("cambió");
  expect(
    (await owner.query(api.inventory.baselines, { businessId }))?.counts,
  ).toMatchObject([{ code: "A", quantity: 2 }]);
});

test("first setup uses report warehouses and prevents codes from a different warehouse", async () => {
  const { t, owner, businessId } = await setup();
  await t.run(async (ctx) => {
    const settings = await ctx.db.query("inventorySettings").first();
    await ctx.db.delete(settings!._id);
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
    for (const [ordinal, warehouse] of ["Local", "Other", "Local"].entries()) {
      await ctx.db.insert("facts", {
        businessId,
        generation,
        ordinal,
        kind: "product",
        day: "2026-12-01",
        data: { key: String(ordinal), label: "Producto", warehouse },
      });
    }
  });
  expect(
    await owner.query(api.inventory.baselines, { businessId }),
  ).toMatchObject({ warehouse: null, warehouses: ["Local", "Other"] });
  const config = {
    businessId,
    warehouse: "Local",
    targetDays: 3,
    enabled: false,
    initialSetup: true,
  };
  await expect(
    owner.mutation(api.inventory.configure, { ...config, warehouse: "Locl" }),
  ).rejects.toThrow("bodega");
  await owner.mutation(api.inventory.configure, config);
  await expect(owner.mutation(api.inventory.configure, config)).rejects.toThrow(
    "Ya se configuró",
  );
  await expect(
    owner.mutation(api.inventory.saveBaseline, {
      businessId,
      create: true,
      day: "2026-12-01",
      changes: [{ code: "1", previous: null, quantity: 4 }],
    }),
  ).rejects.toThrow("catálogo");
  await owner.mutation(api.inventory.saveBaseline, {
    businessId,
    create: true,
    day: "2026-12-01",
    changes: [{ code: "2", previous: null, quantity: 4 }],
  });
});
