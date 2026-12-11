import { v, ConvexError } from "convex/values";
import {
  query,
  mutation,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { requireBusiness } from "./access";
import {
  nextDailyRun,
  reportRange,
  validateRange,
  scheduleSettings,
  nextScheduledRun,
  mergeRanges,
  coverageGaps,
  businessDay,
  addDays,
} from "../lib/vendty-schedule.mjs";

const active = ["queued", "running"];
const importPending = ["uploading", "queued", "processing", "cleaning"];
function canRetryRun(run: any, row: any, imported: any = null) {
  return (
    !!row &&
    run.connectionId === row._id &&
    run.status === "failed" &&
    run.coverageStatus !== "resolved" &&
    (!run.importId || imported?.status === "uploading") &&
    (!!run.jobUuid || run.phase === "claimed")
  );
}
async function coverageData(ctx: any, row: any) {
  const ledger = await ctx.db
    .query("vendtyCoverage")
    .withIndex("by_business", (q: any) => q.eq("businessId", row.businessId))
    .unique();
  const legacy = await ctx.db
    .query("vendtyRuns")
    .withIndex("by_business", (q: any) => q.eq("businessId", row.businessId))
    .order("desc")
    .take(500);
  const ranges = [...(ledger?.ranges ?? [])];
  const unresolved = await ctx.db
    .query("vendtyRuns")
    .withIndex("by_business_coverage", (q: any) =>
      q.eq("businessId", row.businessId).eq("coverageStatus", "blocked"),
    )
    .collect();
  const pending = await ctx.db
    .query("vendtyRuns")
    .withIndex("by_business_coverage", (q: any) =>
      q.eq("businessId", row.businessId).eq("coverageStatus", "pending"),
    )
    .collect();
  let processing = false;
  const blocked: any[] = [];
  const runs = new Map(
    [
      ...legacy.filter((r: any) => !r.coverageStatus),
      ...unresolved,
      ...pending,
    ].map((r: any) => [r._id, r]),
  );
  for (const run of runs.values() as any) {
    const imported = run.importId ? await ctx.db.get(run.importId) : null;
    if (imported?.status === "published") {
      const to =
        run.to < businessDay(run.createdAt)
          ? run.to
          : addDays(businessDay(run.createdAt), -1);
      if (run.from <= to) ranges.push({ from: run.from, to });
    } else if (
      run.status === "completed" &&
      imported &&
      importPending.includes(imported.status)
    )
      processing = true;
    else if (
      ["failed", "uncertain"].includes(run.status) ||
      ["failed", "conflict", "quarantined"].includes(imported?.status)
    )
      blocked.push({
        runId: run._id,
        from: run.from,
        to: run.to,
        status: run.status,
        importStatus: imported?.status,
        importId: run.importId,
        canRetry: canRetryRun(run, row, imported),
      });
  }
  const merged = mergeRanges(ranges);
  const start =
    row.coverageStart ?? merged[0]?.from ?? reportRange(row.lookbackDays).from;
  const checkedThrough = addDays(businessDay(), -1);
  const gaps = coverageGaps(start, checkedThrough, merged);
  const through =
    gaps[0]?.from === start
      ? null
      : gaps.length
        ? addDays(gaps[0].from, -1)
        : checkedThrough;
  return {
    ledger,
    processing,
    start,
    through,
    checkedThrough,
    ranges: merged,
    gaps,
    blocked: blocked.filter((r) => r.to >= start),
  };
}
export async function confirmVendtyCoverage(ctx: any, importId: any) {
  const run = await ctx.db
    .query("vendtyRuns")
    .withIndex("by_import", (q: any) => q.eq("importId", importId))
    .unique();
  if (!run) return;
  const row = await connection(ctx, run.businessId);
  const existing = await ctx.db
    .query("vendtyCoverage")
    .withIndex("by_business", (q: any) => q.eq("businessId", run.businessId))
    .unique();
  const completeTo =
    run.to < businessDay(run.createdAt)
      ? run.to
      : addDays(businessDay(run.createdAt), -1);
  const ranges = mergeRanges([
    ...(existing?.ranges ?? (row ? (await coverageData(ctx, row)).ranges : [])),
    ...(run.from <= completeTo ? [{ from: run.from, to: completeTo }] : []),
  ]);
  if (existing)
    await ctx.db.patch(existing._id, { ranges, updatedAt: Date.now() });
  else
    await ctx.db.insert("vendtyCoverage", {
      businessId: run.businessId,
      ranges,
      updatedAt: Date.now(),
    });
  await ctx.db.patch(run._id, { coverageStatus: "confirmed" });
  const inventory = await ctx.db
    .query("inventorySettings")
    .withIndex("by_business", (q: any) => q.eq("businessId", run.businessId))
    .unique();
  if (inventory) {
    const through = Math.min(
      Date.parse(`${addDays(run.to, 1)}T00:00:00-05:00`),
      Math.floor(run.createdAt / 3600000) * 3600000,
    );
    if (through > (inventory.salesThrough ?? 0))
      await ctx.db.patch(inventory._id, { salesThrough: through });
  }
  const blocked = await ctx.db
    .query("vendtyRuns")
    .withIndex("by_business_coverage", (q: any) =>
      q.eq("businessId", run.businessId).eq("coverageStatus", "blocked"),
    )
    .collect();
  for (const prior of blocked)
    if (prior.from >= run.from && prior.to <= completeTo)
      await ctx.db.patch(prior._id, { coverageStatus: "resolved" });
  if (row?.enabled) {
    const start = row.coverageStart ?? ranges[0]?.from;
    if (start && coverageGaps(start, addDays(businessDay(), -1), ranges).length)
      await ctx.db.patch(row._id, {
        nextRunAt: Math.min(row.nextRunAt, Date.now()),
      });
  }
}
export async function blockVendtyCoverage(ctx: any, importId: any) {
  const run = await ctx.db
    .query("vendtyRuns")
    .withIndex("by_import", (q: any) => q.eq("importId", importId))
    .unique();
  if (run) await ctx.db.patch(run._id, { coverageStatus: "blocked" });
}
async function connection(ctx: any, businessId: any) {
  return ctx.db
    .query("vendtyConnections")
    .withIndex("by_business", (q: any) => q.eq("businessId", businessId))
    .unique();
}
async function activeRuns(ctx: any, businessId: any) {
  return (
    await Promise.all(
      active.map((status) =>
        ctx.db
          .query("vendtyRuns")
          .withIndex("by_business_status", (q: any) =>
            q.eq("businessId", businessId).eq("status", status),
          )
          .collect(),
      ),
    )
  ).flat();
}
async function cancelRuns(ctx: any, businessId: any) {
  const runs = await activeRuns(ctx, businessId);
  for (const run of runs)
    if (active.includes(run.status))
      await ctx.db.patch(run._id, {
        status: "cancelled",
        coverageStatus: "cancelled",
        completedAt: Date.now(),
        lease: undefined,
        leaseUntil: undefined,
      });
}
async function queue(ctx: any, row: any, range: any) {
  const runs = await activeRuns(ctx, row.businessId);
  if (runs.some((r: any) => active.includes(r.status)))
    throw new ConvexError("Ya hay una importación Vendty en curso.");
  return ctx.db.insert("vendtyRuns", {
    businessId: row.businessId,
    connectionId: row._id,
    configRevision: row.revision,
    coverageStatus: "pending",
    ...range,
    status: "queued",
    phase: "claimed",
    createdAt: Date.now(),
  });
}
export async function queueInventorySync(ctx: any, businessId: any) {
  const row = await connection(ctx, businessId);
  if (!row) return "missing";
  if ((await activeRuns(ctx, businessId)).length) return "running";
  const coverage = await coverageData(ctx, row);
  if (coverage.processing) return "running";
  if (coverage.blocked.length) return "blocked";
  const counts = await ctx.db
    .query("inventoryEvents")
    .withIndex("by_business", (q: any) => q.eq("businessId", businessId))
    .take(5001);
  if (counts.length > 5000) return "blocked";
  const start = counts
    .filter((event: any) => event.kind === "count")
    .reduce(
      (day: string, event: any) =>
        businessDay(event.at) < day ? businessDay(event.at) : day,
      addDays(businessDay(), -28),
    );
  const gap = coverageGaps(
    start,
    addDays(businessDay(), -1),
    coverage.ranges,
  )[0];
  const to = gap
    ? gap.to < addDays(gap.from, 30)
      ? gap.to
      : addDays(gap.from, 30)
    : businessDay();
  const from = gap ? gap.from : addDays(to, -1);
  await queue(ctx, row, { from, to });
  return "queued";
}
export async function requireVendtyRun(ctx: any, runId: any, lease: any) {
  const run = runId ? await ctx.db.get(runId) : null;
  const row = run ? await ctx.db.get(run.connectionId) : null;
  if (
    !run ||
    !row ||
    run.status !== "running" ||
    !lease ||
    run.lease !== lease ||
    (run.leaseUntil ?? 0) <= Date.now() ||
    run.configRevision !== row.revision
  )
    throw new ConvexError("La ejecución Vendty fue cancelada o expiró.");
  return run;
}
export const status = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    await requireBusiness(ctx, businessId);
    const row = await connection(ctx, businessId);
    if (!row) return null;
    const { ledger, processing, ...coverage } = await coverageData(ctx, row);
    const runs = await ctx.db
      .query("vendtyRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(15);
    return {
      email: row.email,
      enabled: row.enabled,
      ...scheduleSettings(row),
      coverageStart: coverage.start,
      coverage,
      workerMode: process.env.VENDTY_ECS_CLUSTER ? "fargate" : "local",
      cloudReady: [
        "VENDTY_ECS_CLUSTER",
        "VENDTY_ECS_TASK_DEFINITION",
        "VENDTY_ECS_SUBNETS",
        "VENDTY_ECS_SECURITY_GROUP",
        "VENDTY_ECS_ACCESS_KEY_ID",
        "VENDTY_ECS_SECRET_ACCESS_KEY",
      ].every((name) => !!process.env[name]),
      nextRunAt: row.nextRunAt,
      lastWorkerAt: row.lastWorkerAt,
      runs: await Promise.all(
        runs.map(
          async ({
            _id,
            from,
            to,
            status,
            createdAt,
            completedAt,
            error,
            jobUuid,
            importId,
            phase,
            connectionId,
            coverageStatus,
          }) => {
            const launch = await ctx.db
              .query("vendtyLaunches")
              .withIndex("by_run", (q) => q.eq("runId", _id))
              .unique();
            const imported = importId ? await ctx.db.get(importId) : null;
            return {
              _id,
              from,
              to,
              status,
              createdAt,
              completedAt,
              error,
              jobUuid,
              importStatus: imported?.status,
              cloudStatus: launch?.status,
              cloudError: launch?.error,
              coverageStatus,
              canRetry: canRetryRun(
                {
                  status,
                  phase,
                  jobUuid,
                  importId,
                  connectionId,
                  coverageStatus,
                },
                row,
                imported,
              ),
            };
          },
        ),
      ),
    };
  },
});
export const beginConnect = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await requireBusiness(ctx, businessId);
    const epoch = (business.vendtyEpoch ?? 0) + 1;
    await ctx.db.patch(businessId, { vendtyEpoch: epoch });
    return epoch;
  },
});
export const saveConnection = internalMutation({
  args: {
    businessId: v.id("businesses"),
    email: v.string(),
    encryptedCredentials: v.string(),
    epoch: v.number(),
    tenantId: v.string(),
  },
  handler: async (ctx, { epoch, tenantId, ...args }) => {
    const business = await ctx.db.get(args.businessId);
    if (!business || (business.vendtyEpoch ?? 0) !== epoch)
      throw new ConvexError("La conexión fue cancelada.");
    if (!/^\d+$/.test(tenantId) || tenantId === "0")
      throw new ConvexError("Vendty no identificó el negocio.");
    if (business.vendtyTenantId && business.vendtyTenantId !== tenantId)
      throw new ConvexError("Esta cuenta de Vendty pertenece a otro negocio.");
    await ctx.db.patch(args.businessId, { vendtyTenantId: tenantId });
    const previous = await connection(ctx, args.businessId);
    await cancelRuns(ctx, args.businessId);
    if (previous) {
      await ctx.db.patch(previous._id, {
        ...args,
        enabled: false,
        revision: previous.revision + 1,
      });
      return previous._id;
    }
    return ctx.db.insert("vendtyConnections", {
      ...args,
      enabled: false,
      hourLocal: 6,
      lookbackDays: 3,
      coverageStart: reportRange(3).from,
      nextRunAt: nextDailyRun(6),
      revision: 1,
    });
  },
});
export const configure = mutation({
  args: {
    businessId: v.id("businesses"),
    enabled: v.boolean(),
    hourLocal: v.number(),
    lookbackDays: v.number(),
    scheduleKind: v.optional(
      v.union(v.literal("daily"), v.literal("weekly"), v.literal("interval")),
    ),
    minuteLocal: v.optional(v.number()),
    weekday: v.optional(v.number()),
    intervalHours: v.optional(v.number()),
    coverageStart: v.optional(v.string()),
  },
  handler: async (ctx, { businessId, ...args }) => {
    const business = await requireBusiness(ctx, businessId);
    const row = await connection(ctx, businessId);
    if (!row) throw new ConvexError("Conecta Vendty primero.");
    let nextRunAt;
    let settings;
    const coverage = await coverageData(ctx, row);
    const coverageStart =
      args.coverageStart ?? row.coverageStart ?? coverage.start;
    try {
      settings = scheduleSettings({ ...row, ...args });
      nextRunAt = nextScheduledRun(settings);
      validateRange(coverageStart, coverageStart);
    } catch {
      throw new ConvexError(
        "Revisa la hora, la fecha inicial y el período de 1 a 31 días. La consulta semanal necesita al menos 7 días.",
      );
    }
    await cancelRuns(ctx, businessId);
    await ctx.db.patch(businessId, {
      vendtyEpoch: (business.vendtyEpoch ?? 0) + 1,
    });
    await ctx.db.patch(row._id, {
      ...args,
      ...settings,
      coverageStart,
      nextRunAt,
      revision: row.revision + 1,
    });
  },
});
export const runNow = mutation({
  args: {
    businessId: v.id("businesses"),
    from: v.optional(v.string()),
    to: v.optional(v.string()),
  },
  handler: async (ctx, { businessId, from, to }) => {
    await requireBusiness(ctx, businessId);
    const row = await connection(ctx, businessId);
    if (!row) throw new ConvexError("Conecta Vendty primero.");
    if ((from === undefined) !== (to === undefined))
      throw new ConvexError("Indica ambas fechas.");
    let range;
    try {
      range =
        from && to
          ? validateRange(from, to, Date.now(), { manual: true })
          : reportRange(row.lookbackDays);
    } catch {
      throw new ConvexError(
        "Selecciona hasta 31 días. Hoy está disponible desde las 10:00 p. m., hora de Colombia.",
      );
    }
    return queue(ctx, row, range);
  },
});
export const disconnect = mutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await requireBusiness(ctx, businessId);
    await cancelRuns(ctx, businessId);
    await ctx.db.patch(businessId, {
      vendtyEpoch: (business.vendtyEpoch ?? 0) + 1,
    });
    const row = await connection(ctx, businessId);
    if (row) await ctx.db.delete(row._id);
  },
});
export const retry = mutation({
  args: { businessId: v.id("businesses"), runId: v.id("vendtyRuns") },
  handler: async (ctx, { businessId, runId }) => {
    await requireBusiness(ctx, businessId);
    const row = await connection(ctx, businessId),
      run = await ctx.db.get(runId);
    const imported = run?.importId ? await ctx.db.get(run.importId) : null;
    const launch = await ctx.db
      .query("vendtyLaunches")
      .withIndex("by_run", (q) => q.eq("runId", runId))
      .unique();
    if (launch && !["stopped", "failed"].includes(launch.status))
      throw new ConvexError(
        "La descarga anterior aún no ha terminado. Espera antes de volver a intentar.",
      );
    if (
      !run ||
      run.businessId !== businessId ||
      !canRetryRun(run, row, imported)
    )
      throw new ConvexError("Esta ejecución no se puede reanudar.");
    const runs = await activeRuns(ctx, businessId);
    if (runs.some((r: any) => active.includes(r.status)))
      throw new ConvexError("Ya hay una importación Vendty en curso.");
    if (launch)
      await ctx.db.patch(launch._id, {
        attempt: 0,
        errors: 0,
        nextAttemptAt: 0,
      });
    await ctx.db.patch(runId, {
      status: "queued",
      configRevision: row.revision,
      coverageStatus: "pending",
      attempts: 0,
      nextAttemptAt: 0,
      error: undefined,
      completedAt: undefined,
    });
  },
});
export const tick = internalMutation({
  args: {},
  handler: async (ctx) => {
    const running = await ctx.db
      .query("vendtyRuns")
      .withIndex("by_status", (q) => q.eq("status", "running"))
      .take(100);
    for (const run of running)
      if ((run.leaseUntil ?? 0) <= Date.now()) {
        const uncertain = run.phase === "requesting" && !run.jobUuid;
        await ctx.db.patch(run._id, {
          status: uncertain ? "uncertain" : "queued",
          coverageStatus: uncertain ? "blocked" : "pending",
          lease: undefined,
          leaseUntil: undefined,
          ...(uncertain
            ? {
                error:
                  "No se confirmó la solicitud. Revisa Mis reportes en Vendty antes de volver a ejecutar.",
                completedAt: Date.now(),
              }
            : {}),
        });
      }
    const due = await ctx.db
      .query("vendtyConnections")
      .withIndex("by_due", (q) =>
        q.eq("enabled", true).lte("nextRunAt", Date.now()),
      )
      .take(100);
    for (const row of due) {
      const runs = await activeRuns(ctx, row.businessId);
      if (runs.some((r: any) => active.includes(r.status))) continue;
      const coverage = await coverageData(ctx, row);
      if (coverage.processing || coverage.blocked.length) continue;
      const gap = coverage.gaps[0];
      let range = reportRange(row.lookbackDays);
      if (gap) {
        const end = addDays(gap.from, 30);
        range = { from: gap.from, to: gap.to < end ? gap.to : end };
        const rolling = reportRange(row.lookbackDays);
        if (range.to === coverage.checkedThrough && rolling.from < range.from)
          range.from =
            rolling.from < coverage.start ? coverage.start : rolling.from;
      }
      if (range.from < coverage.start) range.from = coverage.start;
      await queue(ctx, row, range);
      await ctx.db.patch(row._id, {
        coverageStart: coverage.start,
        nextRunAt: nextScheduledRun(row),
      });
    }
  },
});
export const claim = internalMutation({
  args: {
    lease: v.string(),
    runId: v.optional(v.id("vendtyRuns")),
    launchToken: v.optional(v.string()),
  },
  handler: async (ctx, { lease, runId, launchToken }) => {
    let launch = null;
    if (process.env.VENDTY_ECS_CLUSTER) {
      if (!runId || !launchToken)
        throw new ConvexError("Falta identificar la tarea cloud.");
      launch = await ctx.db
        .query("vendtyLaunches")
        .withIndex("by_run", (q) => q.eq("runId", runId))
        .unique();
      if (
        !launch ||
        launch.token !== launchToken ||
        !["launching", "started"].includes(launch.status) ||
        launch.deadline <= Date.now()
      )
        throw new ConvexError("La tarea cloud expiró.");
    }
    const connections = await ctx.db.query("vendtyConnections").take(100);
    for (const row of connections)
      await ctx.db.patch(row._id, { lastWorkerAt: Date.now() });
    const requested = runId ? await ctx.db.get(runId) : null;
    const candidates = runId
      ? requested
        ? [requested]
        : []
      : await ctx.db
          .query("vendtyRuns")
          .withIndex("by_status", (q) => q.eq("status", "queued"))
          .take(100);
    for (const run of candidates) {
      if (run.status !== "queued") continue;
      if ((run.nextAttemptAt ?? 0) > Date.now()) continue;
      const row = await ctx.db.get(run.connectionId);
      if (!row || row.revision !== run.configRevision) {
        await ctx.db.patch(run._id, {
          status: "cancelled",
          coverageStatus: "cancelled",
          completedAt: Date.now(),
        });
        continue;
      }
      await ctx.db.patch(run._id, {
        status: "running",
        lease,
        leaseUntil: Date.now() + 120000,
      });
      if (launch) await ctx.db.patch(launch._id, { status: "claimed" });
      return { ...run, lease, encryptedCredentials: row.encryptedCredentials };
    }
    return null;
  },
});
export const currentRun = internalQuery({
  args: { runId: v.id("vendtyRuns"), lease: v.string() },
  handler: async (ctx, { runId, lease }) => requireVendtyRun(ctx, runId, lease),
});
export const checkpoint = internalMutation({
  args: {
    runId: v.id("vendtyRuns"),
    lease: v.string(),
    phase: v.optional(v.union(v.literal("requesting"), v.literal("waiting"))),
    jobUuid: v.optional(v.string()),
  },
  handler: async (ctx, { runId, lease, phase, jobUuid }) => {
    const run = await requireVendtyRun(ctx, runId, lease);
    if (
      jobUuid &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        jobUuid,
      )
    )
      throw new ConvexError("Reporte inválido.");
    if (jobUuid && run.jobUuid && jobUuid !== run.jobUuid)
      throw new ConvexError("El reporte cambió.");
    if (phase === "requesting" && (run.jobUuid || run.phase === "requesting"))
      throw new ConvexError("La solicitud ya está registrada.");
    if (phase === "waiting" && !jobUuid && !run.jobUuid)
      throw new ConvexError("Falta identificar el reporte.");
    await ctx.db.patch(runId, {
      leaseUntil: Date.now() + 120000,
      ...(phase ? { phase } : {}),
      ...(jobUuid ? { jobUuid } : {}),
    });
    return { ok: true };
  },
});
export const fail = internalMutation({
  args: { runId: v.id("vendtyRuns"), lease: v.string(), code: v.string() },
  handler: async (ctx, { runId, lease, code }) => {
    const run = await requireVendtyRun(ctx, runId, lease);
    const messages: Record<string, string> = {
      login: "Vendty rechazó el inicio de sesión.",
      captcha:
        "Entra a Vendty para completar la verificación que solicita. No se generó un nuevo reporte.",
      report: "Vendty no pudo preparar el reporte.",
      download: "No fue posible descargar un Excel válido.",
      timeout:
        "El reporte no terminó dentro del tiempo permitido. Revisa Mis reportes en Vendty.",
      uncertain:
        "No se confirmó la solicitud. Revisa Mis reportes en Vendty antes de volver a ejecutar.",
      worker:
        "No se pudo completar la descarga del reporte. Vuelve a intentarlo.",
    };
    const uncertain =
      code === "uncertain" || (run.phase === "requesting" && !run.jobUuid);
    const attempts = (run.attempts ?? 0) + 1;
    const retry =
      !uncertain &&
      !!run.jobUuid &&
      ["download", "timeout", "worker"].includes(code) &&
      attempts <= 3;
    await ctx.db.patch(runId, {
      status: uncertain ? "uncertain" : retry ? "queued" : "failed",
      coverageStatus: retry ? "pending" : "blocked",
      error: messages[uncertain ? "uncertain" : code] ?? messages.worker,
      lease: undefined,
      leaseUntil: undefined,
      attempts,
      nextAttemptAt: retry ? Date.now() + 60000 * 2 ** attempts : undefined,
      completedAt: retry ? undefined : Date.now(),
    });
    return { ok: true };
  },
});
