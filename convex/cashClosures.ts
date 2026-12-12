import { v, ConvexError } from "convex/values";
import { internalMutation, query } from "./_generated/server";
import { requireBusiness } from "./access";
import { requireVendtyRun } from "./vendty";
import { closureFields } from "../lib/cash-closure-fields";
import { validateClosure } from "../lib/vendty-cash.mjs";
import { validateInventoryRange } from "../lib/inventory-insights.mjs";

export const receive = internalMutation({
  args: {
    runId: v.id("vendtyRuns"),
    lease: v.string(),
    closures: v.array(v.object(closureFields)),
  },
  handler: async (ctx, { runId, lease, closures }) => {
    const { businessId, from, to } = await requireVendtyRun(ctx, runId, lease);
    if (closures.length > 300) throw new ConvexError("Demasiados cierres.");
    const seen = new Set<string>();
    for (const row of closures) {
      validateClosure(row);
      const day = row.closedAt.slice(0, 10);
      if (day < from || day > to || seen.has(row.shiftId))
        throw new ConvexError("Cierre duplicado o fuera del período.");
      seen.add(row.shiftId);
      const prior = await ctx.db
        .query("cashClosures")
        .withIndex("by_shift", (q) =>
          q.eq("businessId", businessId).eq("shiftId", row.shiftId),
        )
        .unique();
      if (prior) await ctx.db.patch(prior._id, row);
      else await ctx.db.insert("cashClosures", { businessId, ...row });
    }
    return { ok: true };
  },
});

export const list = query({
  args: { businessId: v.id("businesses"), from: v.string(), to: v.string() },
  handler: async (ctx, { businessId, from, to }) => {
    await requireBusiness(ctx, businessId);
    validateInventoryRange(from, to);
    const rows = await ctx.db
      .query("cashClosures")
      .withIndex("by_date", (q) =>
        q
          .eq("businessId", businessId)
          .gte("closedAt", from + " 00:00:00")
          .lte("closedAt", to + " 23:59:59"),
      )
      .order("desc")
      .take(2001);
    if (rows.length > 2000)
      return {
        error: "Hay demasiados cierres. Selecciona un período más corto.",
        rows: [],
      };
    return { error: null, rows };
  },
});
