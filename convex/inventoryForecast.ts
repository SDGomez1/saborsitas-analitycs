"use node";

import { v, ConvexError } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { readSnapshot, objectPrefix, assertObjectKey } from "./aws";
import { buildPurchaseForecast } from "../lib/inventory-forecast.mjs";

export const calculate = action({
  args: { businessId: v.id("businesses"), days: v.optional(v.number()) },
  handler: async (
    ctx,
    { businessId, days },
  ): Promise<
    ReturnType<typeof buildPurchaseForecast> & {
      revision: number;
      calculatedAt: number;
    }
  > => {
    const context = await ctx.runQuery(internal.inventory.forecastContext, {
      businessId,
    });
    const { business, settings } = context;
    const horizon = days ?? settings?.targetDays;
    if (
      !settings ||
      !Number.isInteger(horizon) ||
      horizon! < 2 ||
      horizon! > 90
    )
      throw new ConvexError(
        "Configura el inventario y una cobertura entre 2 y 90 días.",
      );
    if (business.timezone !== "America/Bogota")
      throw new ConvexError(
        "El inventario requiere la zona horaria America/Bogota.",
      );
    if (!business.snapshotKey || !business.snapshotVersion)
      throw new ConvexError(
        "No hay un archivo histórico disponible para esta revisión.",
      );
    assertObjectKey(business.snapshotKey);
    if (
      !business.snapshotKey.startsWith(
        `${objectPrefix("snapshots")}${businessId}/`,
      )
    )
      throw new ConvexError("La revisión histórica no está disponible.");
    const snapshot = JSON.parse(
      (
        await readSnapshot(
          business.snapshotKey,
          business.snapshotVersion,
          100 * 1024 * 1024,
        )
      ).toString("utf8"),
    );
    if (
      snapshot.version !== 1 ||
      !Array.isArray(snapshot.invoices) ||
      !Array.isArray(snapshot.facts)
    )
      throw new ConvexError("El formato del historial no es compatible.");
    let result;
    try {
      result = buildPurchaseForecast({ ...snapshot, context, days: horizon });
    } catch (error) {
      throw new ConvexError(
        error instanceof Error
          ? error.message
          : "No se pudo calcular la reposición.",
      );
    }
    const current = await ctx.runQuery(internal.inventory.forecastContext, {
      businessId,
    });
    if (JSON.stringify(current) !== JSON.stringify(context))
      throw new ConvexError(
        "Los datos cambiaron durante el cálculo. Vuelve a calcular la compra.",
      );
    if (Buffer.byteLength(JSON.stringify(result), "utf8") > 2 * 1024 * 1024)
      throw new ConvexError(
        "El resultado excede el límite de cálculo; no se muestran productos parciales.",
      );
    return { ...result, revision: business.revision, calculatedAt: Date.now() };
  },
});
