import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAuthBackend } from "./auth-helpers";
import { internal } from "../convex/_generated/api";

const send = vi.hoisted(() => vi.fn());
vi.mock("@aws-sdk/client-ecs", async (original) => ({
  ...(await original<typeof import("@aws-sdk/client-ecs")>()),
  ECSClient: class {
    send = send;
  },
}));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T20:00:00Z"));
  send.mockReset();
  for (const [key, value] of Object.entries({
    VENDTY_ECS_CLUSTER: "cluster",
    VENDTY_ECS_TASK_DEFINITION: "definition:1",
    VENDTY_ECS_SUBNETS: "subnet1,subnet2",
    VENDTY_ECS_SECURITY_GROUP: "sg1",
    VENDTY_ECS_ACCESS_KEY_ID: "test",
    VENDTY_ECS_SECRET_ACCESS_KEY: "test",
  }))
    vi.stubEnv(key, value);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
async function setup() {
  const t = createAuthBackend();
  const runId = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert("users", {
      email: "owner@example.test",
    });
    const businessId = await ctx.db.insert("businesses", {
      name: "Test",
      timezone: "America/Bogota",
      ownerId,
      revision: 0,
    });
    const connectionId = await ctx.db.insert("vendtyConnections", {
      businessId,
      email: "owner@example.test",
      encryptedCredentials: "encrypted",
      enabled: true,
      hourLocal: 6,
      lookbackDays: 3,
      nextRunAt: Date.now() + 86400000,
      revision: 1,
    });
    return ctx.db.insert("vendtyRuns", {
      businessId,
      connectionId,
      configRevision: 1,
      from: "2026-12-03",
      to: "2026-12-03",
      status: "queued",
      phase: "claimed",
      coverageStatus: "pending",
      createdAt: Date.now(),
    });
  });
  const launch = () =>
    t.run((ctx) =>
      ctx.db
        .query("vendtyLaunches")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .unique(),
    );
  return { t, runId, launch };
}

test("unknown AWS launch results retry the identical request and client token", async () => {
  const { t, runId, launch } = await setup();
  send.mockRejectedValueOnce(new Error("Network timeout"));
  await t.action(internal.vendtyCloud.tick, {});
  const before = await launch();
  expect(before?.status).toBe("launching");
  expect(
    await t.mutation(internal.vendtyCloudData.reserve, {
      runId,
      token: "other",
      request: {},
    }),
  ).toBeNull();
  vi.setSystemTime(Date.now() + 61000);
  send
    .mockResolvedValueOnce({ tasks: [{ taskArn: "task1" }] })
    .mockResolvedValueOnce({
      tasks: [{ taskArn: "task1", lastStatus: "RUNNING" }],
    });
  await t.action(internal.vendtyCloud.tick, {});
  expect(send.mock.calls[1][0].input).toEqual(send.mock.calls[0][0].input);
  expect((await launch())?.taskArn).toBe("task1");
});

test("startup expiry rechecks a just-claimed task and invalidates unclaimed tasks", async () => {
  const { t, runId, launch } = await setup();
  await t.mutation(internal.vendtyCloudData.reserve, {
    runId,
    token: "token",
    request: { cluster: "cluster" },
  });
  vi.setSystemTime(Date.now() + 9 * 60000);
  await t.mutation(internal.vendty.claim, {
    runId,
    launchToken: "token",
    lease: "lease",
  });
  vi.setSystemTime(Date.now() + 2 * 60000);
  expect(
    await t.mutation(internal.vendtyCloudData.requestStop, {
      runId,
      token: "token",
    }),
  ).toBe(false);
  expect((await launch())?.status).toBe("claimed");
  vi.setSystemTime(Date.now() + 30 * 60000);
  expect(
    await t.mutation(internal.vendtyCloudData.requestStop, {
      runId,
      token: "token",
    }),
  ).toBe(true);
  await expect(
    t.mutation(internal.vendty.claim, {
      runId,
      launchToken: "token",
      lease: "late",
    }),
  ).rejects.toThrow();
});

test("expired ECS metadata recovers a known report rather than leaving an active launch forever", async () => {
  const { t, runId, launch } = await setup();
  const saved = await t.mutation(internal.vendtyCloudData.reserve, {
    runId,
    token: "token",
    request: { cluster: "cluster" },
  });
  await t.mutation(internal.vendtyCloudData.started, {
    runId,
    token: "token",
    taskArn: "task1",
  });
  await t.run(async (ctx) => {
    await ctx.db.patch(runId, {
      jobUuid: "83cec5d2-7e41-49a6-8843-8a0075275496",
      phase: "waiting",
    });
    await ctx.db.patch(saved!._id, { status: "claimed" });
  });
  vi.setSystemTime(Date.now() + 11 * 60000);
  send.mockResolvedValueOnce({
    tasks: [],
    failures: [{ arn: "task1", reason: "MISSING" }],
  });
  await t.action(internal.vendtyCloud.tick, {});
  expect((await launch())?.status).toBe("stopped");
  expect(await t.run((ctx) => ctx.db.get(runId))).toMatchObject({
    status: "queued",
    jobUuid: "83cec5d2-7e41-49a6-8843-8a0075275496",
  });
});

test("repeated launch errors stop after five attempts and leave coverage visibly blocked", async () => {
  const { t, runId, launch } = await setup();
  send.mockRejectedValue(new Error("AWS unavailable"));
  for (let i = 0; i < 6; i++) {
    await t.action(internal.vendtyCloud.tick, {});
    vi.setSystemTime(Date.now() + 61000);
  }
  expect(send).toHaveBeenCalledTimes(5);
  expect((await launch())?.status).toBe("failed");
  expect(await t.run((ctx) => ctx.db.get(runId))).toMatchObject({
    status: "failed",
    coverageStatus: "blocked",
  });
});
