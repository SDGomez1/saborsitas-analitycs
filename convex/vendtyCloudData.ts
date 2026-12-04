import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";

export const pending = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("vendtyRuns")
      .withIndex("by_status", (q) => q.eq("status", "queued"))
      .take(25);
    const launches = (
      await Promise.all(
        ["launching", "started", "claimed", "stopping"].map((status) =>
          ctx.db
            .query("vendtyLaunches")
            .withIndex("by_status", (q) => q.eq("status", status))
            .take(25),
        ),
      )
    ).flat();
    const result = new Map(
      rows.map((run) => [run._id, { run, launch: null as any }]),
    );
    for (const launch of launches) {
      const run = await ctx.db.get(launch.runId);
      if (run) result.set(run._id, { run, launch });
    }
    for (const item of result.values())
      if (!item.launch)
        item.launch = await ctx.db
          .query("vendtyLaunches")
          .withIndex("by_run", (q) => q.eq("runId", item.run._id))
          .unique();
    return [...result.values()];
  },
});

export const reserve = internalMutation({
  args: { runId: v.id("vendtyRuns"), token: v.string(), request: v.any() },
  handler: async (ctx, { runId, token, request }) => {
    const run = await ctx.db.get(runId);
    if (
      !run ||
      run.status !== "queued" ||
      (run.nextAttemptAt ?? 0) > Date.now()
    )
      return null;
    const connection = await ctx.db.get(run.connectionId);
    if (!connection || connection.revision !== run.configRevision) return null;
    const prior = await ctx.db
      .query("vendtyLaunches")
      .withIndex("by_run", (q) => q.eq("runId", runId))
      .unique();
    if (
      prior &&
      ["launching", "started", "claimed", "stopping"].includes(prior.status)
    )
      return null;
    const attempt = (prior?.attempt ?? 0) + 1;
    if (attempt > 5) {
      await ctx.db.patch(runId, {
        status: "failed",
        error:
          "No se pudo descargar el reporte después de cinco intentos. Contacta al administrador si el problema continúa.",
        completedAt: Date.now(),
        coverageStatus: "blocked",
      });
      return null;
    }
    const row = {
      runId,
      token,
      request,
      attempt,
      status: "launching",
      createdAt: Date.now(),
      deadline: Date.now() + 10 * 60000,
      nextAttemptAt: 0,
      taskArn: undefined,
      error: undefined,
      errors: 0,
    };
    if (prior) {
      await ctx.db.patch(prior._id, row);
      return { ...row, _id: prior._id };
    }
    return { ...row, _id: await ctx.db.insert("vendtyLaunches", row) };
  },
});

export const started = internalMutation({
  args: { runId: v.id("vendtyRuns"), token: v.string(), taskArn: v.string() },
  handler: async (ctx, { runId, token, taskArn }) => {
    const launch = await ctx.db
      .query("vendtyLaunches")
      .withIndex("by_run", (q) => q.eq("runId", runId))
      .unique();
    if (
      !launch ||
      launch.token !== token ||
      !["launching", "started", "claimed", "stopping"].includes(launch.status)
    )
      return false;
    await ctx.db.patch(launch._id, {
      taskArn,
      status: ["claimed", "stopping"].includes(launch.status)
        ? launch.status
        : "started",
      error: undefined,
      nextAttemptAt: undefined,
    });
    return true;
  },
});

export const launchError = internalMutation({
  args: { runId: v.id("vendtyRuns"), token: v.string() },
  handler: async (ctx, { runId, token }) => {
    const launch = await ctx.db
      .query("vendtyLaunches")
      .withIndex("by_run", (q) => q.eq("runId", runId))
      .unique();
    if (!launch || launch.token !== token) return;
    const errors = (launch.errors ?? 0) + 1;
    const exhausted = errors >= 5 && !launch.taskArn;
    await ctx.db.patch(launch._id, {
      errors,
      ...(exhausted ? { status: "failed" } : {}),
      nextAttemptAt: Date.now() + 60000,
      error: exhausted
        ? "La descarga no pudo iniciarse después de cinco intentos. Pide al administrador que revise la conexión."
        : "La descarga aún no pudo iniciarse. Se volverá a intentar automáticamente.",
    });
    if (exhausted) {
      const run = await ctx.db.get(runId);
      if (run?.status === "queued")
        await ctx.db.patch(runId, {
          status: "failed",
          coverageStatus: "blocked",
          completedAt: Date.now(),
          error: "No se pudo iniciar la descarga automática.",
        });
    }
  },
});

export const requestStop = internalMutation({
  args: { runId: v.id("vendtyRuns"), token: v.string() },
  handler: async (ctx, { runId, token }) => {
    const launch = await ctx.db
      .query("vendtyLaunches")
      .withIndex("by_run", (q) => q.eq("runId", runId))
      .unique();
    if (!launch || launch.token !== token) return true;
    const run = await ctx.db.get(runId);
    const timeout =
      Date.now() - launch.createdAt > 40 * 60000 ||
      (launch.status !== "claimed" && Date.now() > launch.deadline);
    if (
      launch.status === "stopping" ||
      timeout ||
      !run ||
      !["queued", "running"].includes(run.status) ||
      (launch.status === "claimed" && run.status === "queued")
    ) {
      await ctx.db.patch(launch._id, { status: "stopping" });
      return true;
    }
    return false;
  },
});

export const stopped = internalMutation({
  args: { runId: v.id("vendtyRuns"), token: v.string(), timeout: v.boolean() },
  handler: async (ctx, { runId, token, timeout }) => {
    const launch = await ctx.db
      .query("vendtyLaunches")
      .withIndex("by_run", (q) => q.eq("runId", runId))
      .unique();
    if (!launch || launch.token !== token || launch.status === "stopped")
      return;
    await ctx.db.patch(launch._id, {
      status: "stopped",
      error: timeout
        ? "La descarga tardó más de lo permitido y se detuvo."
        : undefined,
    });
    const run = await ctx.db.get(runId);
    if (!run || !["queued", "running"].includes(run.status)) return;
    const uncertain = run.phase === "requesting" && !run.jobUuid;
    const exhausted = launch.attempt >= 5;
    await ctx.db.patch(runId, {
      status: uncertain ? "uncertain" : exhausted ? "failed" : "queued",
      lease: undefined,
      leaseUntil: undefined,
      nextAttemptAt:
        Date.now() + Math.min(60000 * 2 ** launch.attempt, 15 * 60000),
      ...(uncertain || exhausted
        ? { coverageStatus: "blocked", completedAt: Date.now() }
        : {}),
      error: uncertain
        ? "No se confirmó la solicitud. Revisa Mis reportes en Vendty antes de continuar."
        : exhausted
          ? "La descarga falló después de varios intentos. Revisa el estado del reporte y vuelve a intentarlo."
          : "La descarga se interrumpió y se reanudará automáticamente.",
    });
  },
});
