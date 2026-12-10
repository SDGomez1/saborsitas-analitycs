import { v, ConvexError } from "convex/values";
import {
  query,
  mutation,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireBusiness } from "./access";
import { inventoryCatalog } from "./inventoryCatalog";
import { isCategoryBProduct } from "../lib/dispapeles-matching.mjs";
import { queueInventorySync } from "./vendty";
import {
  buildStock,
  buildStockComparison,
  localTime,
  variantKey,
} from "../lib/inventory-stock.mjs";
import { addDays, businessDay } from "../lib/vendty-schedule.mjs";
import {
  matchOpeningInventory,
  openingDay,
} from "../lib/inventory-opening.mjs";

async function settingsFor(ctx: any, businessId: any) {
  return ctx.db
    .query("inventorySettings")
    .withIndex("by_business", (q: any) => q.eq("businessId", businessId))
    .unique();
}
function validQuantity(value: number, positive = false) {
  if (
    !Number.isFinite(value) ||
    Math.abs(value) > 100000000 ||
    Math.round(value * 1000000) / 1000000 !== value ||
    (positive && value <= 0)
  )
    throw new ConvexError("Cantidad inválida; usa hasta seis decimales.");
}
async function bounded(query: any, limit: number) {
  const rows = await query.take(limit + 1);
  if (rows.length > limit || JSON.stringify(rows).length * 2 > 4 * 1024 * 1024)
    throw new ConvexError(
      "El historial excede el límite de cálculo. No se muestran saldos parciales.",
    );
  return rows;
}
async function requestSync(ctx: any, settings: any) {
  if ((settings.lastRequestedAt ?? 0) > Date.now() - 60000) return "running";
  const gmail = await ctx.db
    .query("gmailConnections")
    .withIndex("by_business", (q: any) =>
      q.eq("businessId", settings.businessId),
    )
    .unique();
  if (gmail && gmail.status !== "reconnect")
    await ctx.scheduler.runAfter(0, internal.gmailActions.syncMailbox, {
      connectionId: gmail._id,
    });
  const sales = await queueInventorySync(ctx, settings.businessId);
  await ctx.db.patch(settings._id, { lastRequestedAt: Date.now() });
  return sales;
}

export const configure = mutation({
  args: {
    businessId: v.id("businesses"),
    warehouse: v.string(),
    targetDays: v.number(),
    enabled: v.boolean(),
  },
  handler: async (ctx, { businessId, ...args }) => {
    const business = await requireBusiness(ctx, businessId);
    if (business.timezone !== "America/Bogota")
      throw new ConvexError(
        "El inventario requiere la zona horaria America/Bogota.",
      );
    if (
      !args.warehouse.trim() ||
      args.warehouse.length > 200 ||
      !Number.isInteger(args.targetDays) ||
      args.targetDays < 2 ||
      args.targetDays > 90
    )
      throw new ConvexError(
        "Indica una bodega y una cobertura entre 2 y 90 días.",
      );
    const existing = await settingsFor(ctx, businessId);
    if (existing && existing.warehouse !== args.warehouse.trim())
      throw new ConvexError(
        "La bodega de recepción ya está configurada. No se puede reasignar el historial.",
      );
    const fields = { ...args, warehouse: args.warehouse.trim() };
    const id =
      existing?._id ??
      (await ctx.db.insert("inventorySettings", { businessId, ...fields }));
    if (existing) await ctx.db.patch(id, fields);
    if (!existing) {
      const gmail = await ctx.db
        .query("gmailConnections")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .unique();
      if (gmail)
        await ctx.db.patch(gmail._id, {
          initialSync: false,
          historyId: undefined,
          syncMode: undefined,
          syncStartHistoryId: undefined,
          syncHistoryId: undefined,
          pageToken: undefined,
          lastSyncAt: undefined,
          syncLeaseToken: undefined,
          syncLeaseUntil: 0,
        });
    }
    if (args.enabled) await requestSync(ctx, await ctx.db.get(id));
  },
});

export const saveMapping = mutation({
  args: {
    businessId: v.id("businesses"),
    name: v.string(),
    options: v.string(),
    components: v.array(v.object({ code: v.string(), units: v.number() })),
    revision: v.number(),
  },
  handler: async (ctx, { businessId, name, options, components, revision }) => {
    const business = await requireBusiness(ctx, businessId);
    if (
      !name.trim() ||
      name.length > 500 ||
      options.length > 500 ||
      !components.length ||
      components.length > 30 ||
      new Set(components.map((row) => row.code)).size !== components.length
    )
      throw new ConvexError("Revisa los productos de la equivalencia.");
    for (const row of components) {
      validQuantity(row.units, true);
      if (
        !row.code.trim() ||
        row.code !== row.code.trim() ||
        row.code.length > 200
      )
        throw new ConvexError("Código Vendty inválido.");
    }
    const key = variantKey(name, options);
    if (options.startsWith('Dispapeles · ')) {
      const settings = await settingsFor(ctx, businessId);
      const catalog = settings ? await inventoryCatalog(ctx, business, settings.warehouse) : [];
      if (components.length !== 1 || !catalog.some(product => product.code === components[0].code && isCategoryBProduct(product)))
        throw new ConvexError('Selecciona un producto existente de categoría B.');
    }
    const previous = await ctx.db
      .query("inventoryMappings")
      .withIndex("by_key", (q) => q.eq("businessId", businessId).eq("key", key))
      .unique();
    if ((previous?.revision ?? 0) !== revision)
      throw new ConvexError(
        "La equivalencia cambió. Actualiza antes de guardar.",
      );
    if (previous)
      await ctx.db.patch(previous._id, { components, revision: revision + 1 });
    else
      await ctx.db.insert("inventoryMappings", {
        businessId,
        key,
        components,
        revision: 1,
      });
  },
});

export const recordEvent = mutation({
  args: {
    businessId: v.id("businesses"),
    code: v.string(),
    kind: v.union(v.literal("count"), v.literal("adjustment")),
    quantity: v.number(),
    day: v.string(),
    reason: v.string(),
    requestId: v.string(),
  },
  handler: async (ctx, { businessId, day, ...args }) => {
    const business = await requireBusiness(ctx, businessId);
    const settings = await settingsFor(ctx, businessId);
    if (!settings) throw new ConvexError("Configura el inventario primero.");
    validQuantity(args.quantity);
    const at = localTime(day);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(at) ||
      businessDay(at) !== day ||
      day > businessDay() ||
      (args.kind === "count" && args.quantity < 0)
    )
      throw new ConvexError(
        "Indica un conteo no negativo y una fecha válida, hasta hoy.",
      );
    if (
      !args.code.trim() ||
      args.code !== args.code.trim() ||
      args.code.length > 200 ||
      !args.reason.trim() ||
      args.reason.length > 500 ||
      !/^[\w-]{16,100}$/.test(args.requestId)
    )
      throw new ConvexError("Indica el producto y el motivo.");
    const prior = await ctx.db
      .query("inventoryEvents")
      .withIndex("by_request", (q) =>
        q.eq("businessId", businessId).eq("requestId", args.requestId),
      )
      .unique();
    if (prior) {
      if (
        prior.code !== args.code ||
        prior.kind !== args.kind ||
        prior.quantity !== args.quantity ||
        prior.at !== at ||
        prior.reason !== args.reason
      )
        throw new ConvexError("La solicitud ya existe con otros datos.");
      return prior._id;
    }
    if (args.kind === "count") {
      const events = await bounded(
        ctx.db
          .query("inventoryEvents")
          .withIndex("by_business", (q) => q.eq("businessId", businessId)),
        5000,
      );
      if (
        events.some(
          (event: any) =>
            event.kind === "count" &&
            event.code === args.code &&
            event.warehouse === settings.warehouse &&
            event.at === at,
        )
      )
        throw new ConvexError(
          "Ya existe un conteo para este producto y fecha. Registra la corrección como ajuste.",
        );
    }
    return ctx.db.insert("inventoryEvents", {
      businessId,
      ...args,
      warehouse: settings.warehouse,
      at,
      createdAt: Date.now(),
      userId: business.ownerId,
    });
  },
});

export const sync = mutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    await requireBusiness(ctx, businessId);
    const settings = await settingsFor(ctx, businessId);
    if (!settings) throw new ConvexError("Configura el inventario primero.");
    return requestSync(ctx, settings);
  },
});

async function openingMatches(ctx: any, business: any, warehouse: string) {
  return matchOpeningInventory(await inventoryCatalog(ctx, business, warehouse));
}

export const openingPreview = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await requireBusiness(ctx, businessId);
    const settings = await settingsFor(ctx, businessId);
    return settings ? openingMatches(ctx, business, settings.warehouse) : [];
  },
});

export const applyOpeningInventory = mutation({
  args: {
    businessId: v.id("businesses"),
  },
  handler: async (ctx, { businessId }) => {
    const business = await requireBusiness(ctx, businessId);
    const settings = await settingsFor(ctx, businessId);
    if (!settings) throw new ConvexError("Configura el inventario primero.");
    if (!business.activeImportId)
      throw new ConvexError("Importa un reporte de ventas primero.");
    const at = localTime(openingDay) + 86400000;
    if (at > Date.now())
      throw new ConvexError("El conteo no puede estar en el futuro.");
    const matches = (
      await openingMatches(ctx, business, settings.warehouse)
    ).filter((row: any) => row.product);
    if (!matches.length)
      throw new ConvexError(
        "No hay coincidencias únicas en los reportes de esta bodega.",
      );
    const events = await bounded(
      ctx.db
        .query("inventoryEvents")
        .withIndex("by_business", (q) => q.eq("businessId", businessId)),
      5000,
    );
    let inserted = 0;
    for (const row of matches) {
      const code = row.product.code;
      const requestId = `opening-${openingDay}-${code}`;
      const prior = events.find((event: any) => event.requestId === requestId);
      if (prior) {
        if (
          prior.at !== at ||
          prior.code !== code ||
          prior.kind !== "count" ||
          prior.quantity !== row.quantity ||
          prior.warehouse !== settings.warehouse
        )
          throw new ConvexError(
            "El conteo ya se guardó con otros datos. Revisa los movimientos antes de continuar.",
          );
        continue;
      }
      if (
        events.some(
          (event: any) =>
            event.kind === "count" &&
            event.code === code &&
            event.warehouse === settings.warehouse &&
            event.at === at,
        )
      )
        throw new ConvexError(
          `Ya existe un conteo para ${row.name} en esa fecha.`,
        );
      await ctx.db.insert("inventoryEvents", {
        businessId,
        warehouse: settings.warehouse,
        code,
        kind: "count",
        quantity: row.quantity,
        at,
        reason: `Inventario físico al cierre del ${openingDay}`,
        requestId,
        createdAt: Date.now(),
        userId: business.ownerId,
      });
      inserted++;
    }
    return inserted;
  },
});

export const syncAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    const settings = await ctx.db.query("inventorySettings").collect();
    for (const row of settings) if (row.enabled) await requestSync(ctx, row);
  },
});

async function inventoryContext(ctx: QueryCtx, businessId: Id<"businesses">) {
  const business = await requireBusiness(ctx, businessId);
  const settings = await settingsFor(ctx, businessId);
  const gmail = await ctx.db
    .query("gmailConnections")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .unique();
  const vendty = await ctx.db
    .query("vendtyConnections")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .unique();
  const latestRun = await ctx.db
    .query("vendtyRuns")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .first();
  const ledger = await ctx.db
    .query("vendtyCoverage")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .unique();
  const purchases = await bounded(
    ctx.db
      .query("inventoryPurchases")
      .withIndex("by_business", (q) => q.eq("businessId", businessId)),
    1000,
  );
  const mappings = await bounded(
    ctx.db
      .query("inventoryMappings")
      .withIndex("by_business", (q) => q.eq("businessId", businessId)),
    1000,
  );
  const events = await bounded(
    ctx.db
      .query("inventoryEvents")
      .withIndex("by_business", (q) => q.eq("businessId", businessId)),
    5000,
  );
  const importId = business.latestImportId ?? business.activeImportId;
  const salesImport = importId ? await ctx.db.get(importId) : null;
  const observedThrough =
    business.to && salesImport?.status === "published"
      ? Math.min(localTime(addDays(business.to, 1)), salesImport.createdAt)
      : 0;
  const through =
    Math.min(
      Date.now(),
      Math.max(
        observedThrough,
        settings?.salesThrough ?? 0,
        ...(ledger?.ranges ?? []).map((range) =>
          localTime(addDays(range.to, 1)),
        ),
      ),
    ) || null;
  const hasReview = purchases.some((row: any) => row.status === "review");
  const purchasesPending = !gmail?.lastSyncAt || gmail.status === "syncing";
  const stale =
    purchasesPending ||
    !through ||
    Date.now() - through > 2 * 3600000 ||
    !vendty ||
    ["error", "reconnect"].includes(gmail?.status ?? "") ||
    ["failed", "uncertain"].includes(latestRun?.status ?? "");
  return {
    business,
    settings,
    gmail,
    vendty,
    latestRun,
    ledger,
    purchases,
    mappings,
    events,
    through,
    hasReview,
    purchasesPending,
    stale,
  };
}

export const forecastContext = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const data = await inventoryContext(ctx, businessId);
    const purchases = data.purchases.filter((row: any) => (row.source ?? row.order?.source) !== 'dispapeles');
    return {
      business: data.business,
      settings: data.settings,
      purchases,
      mappings: data.mappings.filter((row: any) => !JSON.parse(row.key)[1]?.startsWith('dispapeles · ')),
      events: data.events,
      through: data.through,
      ranges: data.ledger?.ranges ?? [],
      stale: data.stale,
      hasReview: purchases.some((row: any) => row.status === 'review'),
      purchasesPending: data.purchasesPending,
    };
  },
});

export const comparison = query({
  args: { businessId: v.id("businesses"), at: v.optional(v.number()) },
  handler: async (ctx, { businessId, at }) => {
    const data = await inventoryContext(ctx, businessId);
    const {
      business,
      settings,
      events,
      purchases,
      mappings,
      gmail,
      ledger,
      through,
    } = data;
    const baselines = [
      ...new Set<number>(
        events
          .filter(
            (event: any) =>
              event.kind === "count" &&
              event.warehouse === settings?.warehouse &&
              event.at <= Date.now(),
          )
          .map((event: any) => event.at),
      ),
    ].sort((a, b) => b - a);
    const selectedAt = at ?? baselines[0] ?? null;
    if (at !== undefined && !baselines.includes(at))
      throw new ConvexError("Selecciona un conteo registrado en esta bodega.");
    const result = {
      warehouse: settings?.warehouse ?? null,
      baselines,
      at: selectedAt,
    };
    if (!settings || selectedAt === null) return { ...result, rows: [] };
    const codes = new Set(
      events
        .filter(
          (event: any) =>
            event.kind === "count" &&
            event.warehouse === settings.warehouse &&
            event.at === selectedAt,
        )
        .map((event: any) => event.code),
    );
    const previous = new Map<string, number>();
    for (const event of events)
      if (
        event.kind === "count" &&
        event.warehouse === settings.warehouse &&
        codes.has(event.code) &&
        event.at < selectedAt
      )
        previous.set(
          event.code,
          Math.max(previous.get(event.code) ?? -Infinity, event.at),
        );
    const start = previous.size
      ? businessDay(Math.min(...previous.values()))
      : null;
    const facts =
      business.activeImportId && start
        ? (
            await bounded(
              ctx.db.query("facts").withIndex("by_generation_kind_day", (q) =>
                q
                  .eq("generation", business.activeImportId!)
                  .eq("kind", "product")
                  .gte("day", start)
                  .lte("day", businessDay(selectedAt - 1)),
              ),
              12000,
            )
          ).map((row: any) => row.data)
        : [];
    const rows = buildStockComparison({
      at: selectedAt,
      events,
      purchases,
      mappings,
      facts,
      warehouse: settings.warehouse,
      ranges: ledger?.ranges ?? [],
      salesThrough: business.activeImportId ? through : null,
      purchasesPending:
        !gmail?.lastSyncAt ||
        gmail.lastSyncAt < selectedAt ||
        gmail.status === "syncing",
    });
    if (business.activeImportId)
      for (const row of rows) {
        if (row.name !== row.code) continue;
        const fact = await ctx.db
          .query("facts")
          .withIndex("by_generation_product_catalog", (q) =>
            q
              .eq("generation", business.activeImportId!)
              .eq("kind", "product")
              .eq("data.warehouse", settings.warehouse)
              .eq("data.key", row.code),
          )
          .first();
        if (typeof fact?.data.label === "string") row.name = fact.data.label;
      }
    return { ...result, rows };
  },
});

export const dashboard = query({
  args: { businessId: v.id("businesses"), refresh: v.number() },
  handler: async (ctx, { businessId }) => {
    const {
      business,
      settings,
      gmail,
      vendty,
      latestRun,
      ledger,
      purchases,
      mappings,
      events,
      through,
      purchasesPending,
      stale,
    } = await inventoryContext(ctx, businessId);
    const hasReview = purchases.some((row: any) => row.status === 'review' && (row.source ?? row.order?.source) !== 'dispapeles');
    const beverageHasReview = purchases.some((row: any) => row.status === 'review' && (row.source ?? row.order?.source) === 'dispapeles');
    const latestCounts = new Map<string, number>();
    for (const event of events)
      if (
        event.kind === "count" &&
        event.warehouse === settings?.warehouse &&
        event.at <= (through ?? Date.now())
      )
        latestCounts.set(
          event.code,
          Math.max(latestCounts.get(event.code) ?? 0, event.at),
        );
    const start = businessDay(
      Math.min(
        (through ?? Date.now()) - 28 * 86400000,
        ...latestCounts.values(),
      ),
    );
    const facts = business.activeImportId
      ? (
          await bounded(
            ctx.db
              .query("facts")
              .withIndex("by_generation_kind_day", (q) =>
                q
                  .eq("generation", business.activeImportId!)
                  .eq("kind", "product")
                  .gte("day", start),
              ),
            12000,
          )
        ).map((row: any) => row.data)
      : [];
    const variants = new Map<string, any>();
    for (const purchase of purchases)
      if (purchase.status === "received")
        for (const item of purchase.order.items)
          variants.set(variantKey(item.name, item.options), {
            key: variantKey(item.name, item.options),
            name: item.name,
            options: item.options,
            category: item.category,
            unitsPerPack: item.unitsPerPack,
          });
    const stock =
      settings && through
        ? buildStock({
            purchases,
            mappings,
            events,
            facts,
            warehouse: settings.warehouse,
            through,
            ranges: ledger?.ranges ?? [],
            targetDays: settings.targetDays,
          })
        : null;
    if (stock && business.activeImportId && settings)
      for (const product of stock.products) {
        if (product.name !== product.code) continue;
        const fact = await ctx.db.query("facts").withIndex("by_generation_product_catalog", q =>
          q.eq("generation", business.activeImportId!).eq("kind", "product").eq("data.warehouse", settings.warehouse).eq("data.key", product.code),
        ).first();
        if (typeof fact?.data.label === "string") product.name = fact.data.label;
      }
    if (stock)
      for (const product of stock.products) {
        const beverageReview = beverageHasReview && isCategoryBProduct(product);
        if (beverageReview) product.reliable = false;
        if (stale || hasReview || beverageReview) {
          product.suggested = null;
          product.daysRemaining = null;
        }
      }
    return {
      settings,
      mappings,
      events: events
        .sort((a: any, b: any) => b.createdAt - a.createdAt)
        .slice(0, 100),
      variants: [...variants.values()],
      beverageCatalog: settings && [...variants.values()].some(item => item.category === 'B')
        ? (await inventoryCatalog(ctx, business, settings.warehouse)).filter(isCategoryBProduct)
        : [],
      warehouses: [
        ...new Set(facts.map((row: any) => row.warehouse)),
      ] as string[],
      catalog: [
        ...new Map(
          facts
            .filter((row: any) => row.kind === "product")
            .map((row: any) => [row.key, { code: row.key, name: row.label }]),
        ).values(),
      ],
      through,
      purchasesPending,
      stale,
      gmail: gmail
        ? {
            status: gmail.status,
            lastSyncAt: gmail.lastSyncAt,
            error: gmail.lastError,
          }
        : null,
      vendty: vendty
        ? {
            status: latestRun?.status,
            error: latestRun?.error,
            requestedAt: latestRun?.createdAt,
          }
        : null,
      hasReview,
      beverageHasReview,
      stock,
    };
  },
});
