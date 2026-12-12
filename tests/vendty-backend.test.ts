import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  createAuthBackend,
  seedBusiness,
  sessionIdentity,
} from "./auth-helpers";
import { api, internal } from "../convex/_generated/api";
import {
  nextDailyRun,
  reportRange,
  validateRange,
} from "../lib/vendty-schedule.mjs";

vi.mock("../convex/workflows", () => ({
  workflow: { start: async () => "test-workflow" },
}));
const email = "owner@example.test";
const jobUuid = "83cec5d2-7e41-49a6-8843-8a0075275496";
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T15:00:00Z"));
  vi.stubEnv("AUTH_ALLOWED_EMAILS", email);
  vi.stubEnv("CONVEX_CLOUD_URL", "https://test.convex.cloud");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
async function setup() {
  const t = createAuthBackend();
  const password = "A safe example sentence 927!";
  await t.mutation(internal.users.provisionOwner, { email, password });
  const login = await t.mutation(api.auth.signInWithUsernamePassword, {
    username: email,
    password,
  });
  if (login.status !== "complete") throw Error("Authentication failed");
  const owner = t.withIdentity(sessionIdentity(login.tokens));
  const businessId = await seedBusiness(owner, "Vendty tests");
  const connectionId = await t.mutation(internal.vendty.saveConnection, {
    businessId,
    email,
    encryptedCredentials: "never-exposed",
    epoch: 0,
    tenantId: "123",
  });
  return { t, owner, businessId, connectionId };
}

test("cash closures require the active worker lease, stay in the business and update by shift", async () => {
  const { t, owner, businessId } = await setup();
  const range = { businessId, from: "2026-12-03", to: "2026-12-03" };
  const runId = await owner.mutation(api.vendty.runNow, range);
  const lease = "closures";
  await t.mutation(internal.vendty.claim, { lease });
  const row = {
    shiftId: "14",
    warehouse: "Local",
    register: "Caja 1",
    openedAt: "2026-12-03 06:00:00",
    closedAt: "2026-12-03 22:00:00",
    openingCents: 5000,
    salesCents: 7000,
    reportedCents: 12500,
    expectedCents: 12000,
  };
  const args = { runId, lease, closures: [row] };
  const receive = internal.cashClosures.receive;
  await expect(
    t.mutation(receive, { ...args, lease: "other" }),
  ).rejects.toThrow();
  for (const invalid of [
    { closedAt: "2026-12-04 01:00:00" },
    { salesCents: 0.5 },
    { shiftId: "" },
  ]) {
    await expect(
      t.mutation(receive, { ...args, closures: [{ ...row, ...invalid }] }),
    ).rejects.toThrow();
  }
  await expect(
    t.mutation(receive, { ...args, closures: [row, row] }),
  ).rejects.toThrow();
  expect((await owner.query(api.cashClosures.list, range)).rows).toEqual([]);
  await t.mutation(receive, args);
  await t.mutation(receive, {
    ...args,
    closures: [{ ...row, reportedCents: 12000 }],
  });
  const result = await owner.query(api.cashClosures.list, range);
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0]).toMatchObject({ businessId, reportedCents: 12000 });
  await expect(t.query(api.cashClosures.list, range)).rejects.toThrow();
  const other = await seedBusiness(owner, "Otro");
  expect(
    (await owner.query(api.cashClosures.list, { ...range, businessId: other }))
      .rows,
  ).toEqual([]);
  await owner.mutation(api.vendty.disconnect, { businessId });
  await expect(t.mutation(receive, args)).rejects.toThrow();
});

test("Vendty credentials and settings are owner-only and stale credential saves cannot reconnect", async () => {
  const { t, owner, businessId } = await setup();
  await expect(t.query(api.vendty.status, { businessId })).rejects.toThrow();
  await expect(
    t.mutation(api.vendty.configure, {
      businessId,
      enabled: true,
      hourLocal: 6,
      lookbackDays: 1,
    }),
  ).rejects.toThrow();
  const state = await owner.query(api.vendty.status, { businessId });
  expect(JSON.stringify(state)).not.toContain("never-exposed");
  expect(state).toMatchObject({
    enabled: false,
    hourLocal: 6,
    lookbackDays: 3,
  });
  const epoch = await owner.mutation(internal.vendty.beginConnect, {
    businessId,
  });
  await owner.mutation(api.vendty.disconnect, { businessId });
  await expect(
    t.mutation(internal.vendty.saveConnection, {
      businessId,
      email,
      encryptedCredentials: "late",
      epoch,
      tenantId: "123",
    }),
  ).rejects.toThrow("cancelada");
});

test("daily schedules use Colombia complete days and repeated ticks do not duplicate a run", async () => {
  const { t, owner, businessId, connectionId } = await setup();
  await owner.mutation(api.vendty.configure, {
    businessId,
    enabled: true,
    hourLocal: 6,
    lookbackDays: 2,
    coverageStart: "2026-12-03",
  });
  const due = Date.parse("2026-12-05T11:00:00Z");
  vi.setSystemTime(due + 60000);
  await t.mutation(internal.vendty.tick, {});
  await t.mutation(internal.vendty.tick, {});
  const state = await owner.query(api.vendty.status, { businessId });
  expect(state?.runs).toHaveLength(1);
  expect(state?.runs[0]).toMatchObject({
    from: "2026-12-03",
    to: "2026-12-04",
    status: "queued",
  });
  expect((await t.run((ctx) => ctx.db.get(connectionId)))?.nextRunAt).toBe(
    Date.parse("2026-12-06T11:00:00Z"),
  );
  expect(reportRange(1, Date.parse("2026-12-01T04:00:00Z"))).toEqual({
    from: "2026-11-29",
    to: "2026-11-29",
  });
  expect(nextDailyRun(6, due)).toBe(due + 86400000);
  for (const pair of [
    ["2026-02-30", "2026-03-01"],
    ["2026-11-01", "2026-12-02"],
    ["2026-12-04", "2026-12-05"],
  ])
    expect(() =>
      validateRange(
        ...(pair as [string, string]),
        Date.parse("2026-12-05T12:00:00Z"),
      ),
    ).toThrow();
});

test("manual current-day reports require 22:00 Colombia and owner access", async () => {
  const { t, owner, businessId } = await setup();
  const args = { businessId, from: "2026-12-04", to: "2026-12-04" };
  vi.setSystemTime(new Date("2026-12-04T21:59:59.999-05:00"));
  await expect(owner.mutation(api.vendty.runNow, args)).rejects.toThrow(
    "10:00",
  );
  vi.setSystemTime(new Date("2026-12-04T22:00:00-05:00"));
  await expect(t.mutation(api.vendty.runNow, args)).rejects.toThrow();
  await expect(
    owner.mutation(api.vendty.runNow, { ...args, to: "2026-12-05" }),
  ).rejects.toThrow("10:00");
  await expect(
    owner.mutation(api.vendty.runNow, { businessId, from: args.from }),
  ).rejects.toThrow("ambas fechas");
  const runId = await owner.mutation(api.vendty.runNow, args);
  expect(await t.run((ctx) => ctx.db.get(runId))).toMatchObject({
    ...args,
    status: "queued",
  });
  expect(
    await t.mutation(internal.vendty.claim, { lease: "today" }),
  ).toMatchObject({
    _id: runId,
    ...args,
  });
  vi.setSystemTime(new Date("2026-12-05T00:00:00-05:00"));
  await expect(
    owner.mutation(api.vendty.runNow, {
      businessId,
      from: "2026-12-05",
      to: "2026-12-05",
    }),
  ).rejects.toThrow("10:00");
});

test("manual defaults and automatic reports still end yesterday after 22:00", async () => {
  const { t, owner, businessId } = await setup();
  vi.setSystemTime(new Date("2026-12-04T22:00:00-05:00"));
  const runId = await owner.mutation(api.vendty.runNow, { businessId });
  expect(await t.run((ctx) => ctx.db.get(runId))).toMatchObject({
    from: "2026-12-01",
    to: "2026-12-03",
  });
  await owner.mutation(api.vendty.configure, {
    businessId,
    enabled: true,
    hourLocal: 23,
    lookbackDays: 3,
  });
  vi.setSystemTime(new Date("2026-12-04T23:00:00-05:00"));
  await t.mutation(internal.vendty.tick, {});
  const state = await owner.query(api.vendty.status, { businessId });
  expect(state?.runs[0]).toMatchObject({
    from: "2026-12-01",
    to: "2026-12-03",
    status: "queued",
  });
});

test("expired requesting leases become uncertain and known jobs resume without a second export", async () => {
  const { t, owner, businessId } = await setup();
  const runId = await owner.mutation(api.vendty.runNow, { businessId });
  expect(
    (await t.mutation(internal.vendty.claim, { lease: "first" }))?._id,
  ).toBe(runId);
  expect(
    await t.mutation(internal.vendty.claim, { lease: "second" }),
  ).toBeNull();
  await t.mutation(internal.vendty.checkpoint, {
    runId,
    lease: "first",
    phase: "requesting",
  });
  vi.setSystemTime(Date.now() + 121000);
  await t.mutation(internal.vendty.tick, {});
  expect(
    (await owner.query(api.vendty.status, { businessId }))?.runs[0].status,
  ).toBe("uncertain");
  const second = await owner.mutation(api.vendty.runNow, { businessId });
  await t.mutation(internal.vendty.claim, { lease: "third" });
  await t.mutation(internal.vendty.checkpoint, {
    runId: second,
    lease: "third",
    phase: "waiting",
    jobUuid,
  });
  vi.setSystemTime(Date.now() + 121000);
  await t.mutation(internal.vendty.tick, {});
  expect(
    await t.mutation(internal.vendty.claim, { lease: "resumed" }),
  ).toMatchObject({ _id: second, jobUuid });
  await expect(
    t.mutation(internal.vendty.checkpoint, {
      runId: second,
      lease: "resumed",
      phase: "requesting",
    }),
  ).rejects.toThrow("registrada");
  await expect(
    t.mutation(internal.vendty.checkpoint, { runId: second, lease: "third" }),
  ).rejects.toThrow("expiró");
});

test("pausing invalidates a downloaded report lease before import publication", async () => {
  const { t, owner, businessId } = await setup();
  const runId = await owner.mutation(api.vendty.runNow, { businessId });
  await t.mutation(internal.vendty.claim, { lease: "worker" });
  await t.mutation(internal.vendty.checkpoint, {
    runId,
    lease: "worker",
    phase: "waiting",
    jobUuid,
  });
  const args = {
    businessId,
    filename: "report.xlsx",
    size: 100,
    objectKey: "incoming/report.xlsx",
    source: "vendty" as const,
    vendtyRunId: runId,
    lease: "worker",
  };
  const importId = await t.mutation(internal.imports.reserve, args);
  expect(await t.mutation(internal.imports.reserve, args)).toBe(importId);
  await owner.mutation(api.vendty.configure, {
    businessId,
    enabled: false,
    hourLocal: 6,
    lookbackDays: 1,
  });
  await expect(
    t.mutation(internal.imports.received, {
      importId,
      objectKey: "raw/report.xlsx",
      vendtyRunId: runId,
      lease: "worker",
    }),
  ).rejects.toThrow();
  expect((await t.query(internal.imports.get, { importId }))?.status).toBe(
    "uploading",
  );
  expect(
    (await owner.query(api.vendty.status, { businessId }))?.runs[0].status,
  ).toBe("cancelled");
});

test("worker HTTP rejects absent and incorrect secrets before claiming work", async () => {
  const { t, owner, businessId } = await setup();
  await owner.mutation(api.vendty.runNow, { businessId });
  vi.stubEnv("VENDTY_WORKER_TOKEN", "a".repeat(48));
  expect(
    (await t.fetch("/vendty/claim", { method: "POST", body: "{}" })).status,
  ).toBe(401);
  expect(
    (
      await t.fetch("/vendty/claim", {
        method: "POST",
        body: "{}",
        headers: { Authorization: "Bearer " + "b".repeat(48) },
      })
    ).status,
  ).toBe(401);
  expect(
    (await owner.query(api.vendty.status, { businessId }))?.runs[0].status,
  ).toBe("queued");
});

test("safe retries preserve the report and imported merchant identity survives disconnect", async () => {
  const { t, owner, businessId } = await setup();
  const runId = await owner.mutation(api.vendty.runNow, { businessId });
  await t.mutation(internal.vendty.claim, { lease: "first" });
  await t.mutation(internal.vendty.checkpoint, {
    runId,
    lease: "first",
    phase: "waiting",
    jobUuid,
  });
  await t.mutation(internal.vendty.fail, {
    runId,
    lease: "first",
    code: "download",
  });
  expect(
    await t.mutation(internal.vendty.claim, { lease: "early" }),
  ).toBeNull();
  vi.setSystemTime(Date.now() + 121000);
  expect(
    await t.mutation(internal.vendty.claim, { lease: "retry" }),
  ).toMatchObject({ _id: runId, jobUuid });
  await owner.mutation(api.vendty.disconnect, { businessId });
  await expect(
    t.mutation(internal.vendty.saveConnection, {
      businessId,
      email,
      encryptedCredentials: "other",
      epoch: 1,
      tenantId: "999",
    }),
  ).rejects.toThrow("otro negocio");
  expect((await t.run((ctx) => ctx.db.get(businessId)))?.vendtyTenantId).toBe(
    "123",
  );
});

test("resuming a historical failure blocks new runs and is cancelled on pause", async () => {
  const { t, owner, businessId, connectionId } = await setup();
  const runId = await t.run(async (ctx) => {
    const common = {
      businessId,
      connectionId,
      configRevision: 1,
      from: "2026-11-01",
      to: "2026-11-01",
      phase: "waiting",
      jobUuid,
    };
    const old = await ctx.db.insert("vendtyRuns", {
      ...common,
      status: "failed",
      createdAt: 1,
    });
    for (let i = 0; i < 110; i++)
      await ctx.db.insert("vendtyRuns", {
        ...common,
        status: "completed",
        createdAt: i + 2,
      });
    return old;
  });
  await owner.mutation(api.vendty.retry, { businessId, runId });
  await expect(
    owner.mutation(api.vendty.runNow, { businessId }),
  ).rejects.toThrow("en curso");
  await owner.mutation(api.vendty.configure, {
    businessId,
    enabled: false,
    hourLocal: 6,
    lookbackDays: 1,
  });
  expect((await t.run((ctx) => ctx.db.get(runId)))?.status).toBe("cancelled");
});

async function publishDeclared(
  t: any,
  businessId: any,
  connectionId: any,
  from: string,
  to: string,
) {
  const importId = await t.run(async (ctx: any) => {
    const business = await ctx.db.get(businessId);
    const id = await ctx.db.insert("imports", {
      businessId,
      filename: "transactions.xlsx",
      size: 100,
      objectKey: "dev/raw/test.xlsx",
      source: "vendty",
      status: "processing",
      createdAt: Date.now(),
      baseRevision: business.revision,
      snapshotKey: "dev/snapshots/test.json",
      reportFrom: from,
      reportTo: to,
      from: to,
      to,
      stagedInvoices: 0,
      stagedFacts: 0,
      expectedInvoices: 0,
      expectedFacts: 0,
    });
    await ctx.db.insert("vendtyRuns", {
      businessId,
      connectionId,
      configRevision: 1,
      from,
      to,
      status: "completed",
      phase: "uploading",
      createdAt: Date.now(),
      importId: id,
      coverageStatus: "pending",
    });
    await ctx.db.patch(businessId, { processingImportId: id });
    return id;
  });
  await t.mutation(internal.imports.publish, { importId });
  return importId;
}

test("published declared scopes fill gaps only after publication and later dates do not hide holes", async () => {
  const { t, owner, businessId, connectionId } = await setup();
  await owner.mutation(api.vendty.configure, {
    businessId,
    enabled: true,
    hourLocal: 6,
    lookbackDays: 3,
    coverageStart: "2026-11-01",
  });
  await publishDeclared(
    t,
    businessId,
    connectionId,
    "2026-11-01",
    "2026-11-03",
  );
  await publishDeclared(
    t,
    businessId,
    connectionId,
    "2026-11-05",
    "2026-12-03",
  );
  let state = await owner.query(api.vendty.status, { businessId });
  expect(state?.coverage.through).toBe("2026-11-03");
  expect(state?.coverage.gaps).toEqual([
    { from: "2026-11-04", to: "2026-11-04" },
  ]);
  await t.mutation(internal.vendty.tick, {});
  state = await owner.query(api.vendty.status, { businessId });
  expect(state?.runs[0]).toMatchObject({
    from: "2026-11-04",
    to: "2026-11-04",
    status: "queued",
  });
  expect(state?.coverage.through).toBe("2026-11-03");
});

test("backfill is bounded to 31 days and schedule edits cannot erase missing older dates", async () => {
  const { t, owner, businessId } = await setup();
  await owner.mutation(api.vendty.configure, {
    businessId,
    enabled: true,
    hourLocal: 6,
    minuteLocal: 25,
    lookbackDays: 3,
    coverageStart: "2026-09-01",
  });
  vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));
  await t.mutation(internal.vendty.tick, {});
  let state = await owner.query(api.vendty.status, { businessId });
  expect(state?.runs[0]).toMatchObject({
    from: "2026-09-01",
    to: "2026-10-01",
  });
  await owner.mutation(api.vendty.configure, {
    businessId,
    enabled: true,
    hourLocal: 7,
    lookbackDays: 14,
    scheduleKind: "weekly",
    weekday: 1,
  });
  state = await owner.query(api.vendty.status, { businessId });
  expect(state?.coverage.start).toBe("2026-09-01");
  expect(state?.coverage.through).toBeNull();
});

test("terminal failures remain visible and block repeated automatic report creation", async () => {
  const { t, owner, businessId } = await setup();
  await owner.mutation(api.vendty.configure, {
    businessId,
    enabled: true,
    hourLocal: 6,
    lookbackDays: 3,
    coverageStart: "2026-12-01",
  });
  const runId = await owner.mutation(api.vendty.runNow, { businessId });
  await t.mutation(internal.vendty.claim, { lease: "failed-login" });
  await t.mutation(internal.vendty.fail, {
    runId,
    lease: "failed-login",
    code: "login",
  });
  vi.setSystemTime(new Date("2026-12-06T12:00:00Z"));
  await t.mutation(internal.vendty.tick, {});
  const state = await owner.query(api.vendty.status, { businessId });
  expect(state?.runs).toHaveLength(1);
  expect(state?.coverage.blocked[0]).toMatchObject({ runId, canRetry: true });
  expect(state?.coverage.through).toBeNull();
  await owner.mutation(api.vendty.retry, { businessId, runId });
  expect(
    (await owner.query(api.vendty.status, { businessId }))?.coverage.blocked,
  ).toEqual([]);
});

test("cloud claims require the run-specific launch token and never claim another queued run", async () => {
  const { t, owner, businessId } = await setup();
  const runId = await owner.mutation(api.vendty.runNow, { businessId });
  vi.stubEnv("VENDTY_ECS_CLUSTER", "cluster");
  await t.run((ctx) =>
    ctx.db.insert("vendtyLaunches", {
      runId,
      token: "right",
      attempt: 1,
      status: "started",
      createdAt: Date.now(),
      deadline: Date.now() + 600000,
    }),
  );
  await expect(
    t.mutation(internal.vendty.claim, { lease: "wrong" }),
  ).rejects.toThrow("identificar");
  await expect(
    t.mutation(internal.vendty.claim, {
      lease: "wrong",
      runId,
      launchToken: "wrong",
    }),
  ).rejects.toThrow("expiró");
  expect(
    await t.mutation(internal.vendty.claim, {
      lease: "right",
      runId,
      launchToken: "right",
    }),
  ).toMatchObject({ _id: runId });
  expect(
    (
      await t.run((ctx) =>
        ctx.db
          .query("vendtyLaunches")
          .withIndex("by_run", (q) => q.eq("runId", runId))
          .unique(),
      )
    )?.status,
  ).toBe("claimed");
});
