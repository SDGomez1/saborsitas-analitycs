import { addDays, coverageGaps } from "./vendty-schedule.mjs";
import { scaledDecimal } from "./analytics.mjs";

export const variantKey = (name, options = "") =>
  JSON.stringify(
    [name, options].map((value) =>
      value
        .normalize("NFC")
        .trim()
        .replace(/\s+/gu, " ")
        .toLocaleLowerCase("es-CO"),
    ),
  );
export const localTime = (day, hour = "00") =>
  Date.parse(`${day}T${hour}:00:00-05:00`);
export const receiptTime = (order) =>
  order.source === "dispapeles"
    ? Date.parse(`${order.confirmedAt}-05:00`)
    : localTime(addDays(order.confirmedAt.slice(0, 10), 1), "15");
const units = (value) => {
  if (
    value > BigInt(Number.MAX_SAFE_INTEGER) ||
    value < -BigInt(Number.MAX_SAFE_INTEGER)
  )
    throw Error("Cantidad de inventario fuera de precisión segura.");
  return Number(value) / 1000000;
};

export function buildStock({
  purchases,
  mappings,
  events,
  facts,
  warehouse,
  through,
  ranges,
  targetDays = 3,
}) {
  const map = new Map(mappings.map((row) => [row.key, row]));
  const products = new Map(),
    unmapped = new Map();
  const product = (code, name = code) => {
    if (!products.has(code))
      products.set(code, {
        code,
        name,
        received: 0n,
        incoming: 0n,
        sold: 0n,
        internal: 0n,
        returned: 0n,
        adjustments: 0n,
        demand: 0n,
        cost: 0n,
        costUnits: 0n,
        purchaseCost: 0n,
        purchaseUnits: 0n,
        unknownPurchaseCost: false,
        count: null,
      });
    const row = products.get(code);
    if (name !== code) row.name = name;
    return row;
  };
  for (const event of events) {
    if (event.warehouse !== warehouse || event.at > through) continue;
    const row = product(event.code);
    if (
      event.kind === "count" &&
      (!row.count ||
        event.at > row.count.at ||
        (event.at === row.count.at && event.createdAt > row.count.createdAt))
    )
      row.count = event;
  }
  const demandStart = through - 28 * 86400000;
  for (const mapping of mappings)
    for (const component of mapping.components) product(component.code);
  for (const fact of facts) {
    if (fact.kind !== "product" || fact.warehouse !== warehouse) continue;
    const row = product(fact.key, fact.label),
      at = localTime(fact.day, fact.hour);
    if (at >= through) continue;
    const quantity = scaledDecimal(fact.quantity);
    if (at >= demandStart) row.demand += quantity;
    if (row.count && at >= row.count.at) {
      row.sold += quantity;
      if (fact.internal) row.internal += quantity;
      row.returned += scaledDecimal(fact.returned);
      row.cost += BigInt(fact.cost);
      row.costUnits += quantity;
    }
  }
  const earliestCount = Math.min(
    ...[...products.values()]
      .filter((row) => row.count)
      .map((row) => row.count.at),
  );
  for (const purchase of purchases) {
    if (purchase.status !== "received" || !purchase.order) continue;
    const at = receiptTime(purchase.order);
    for (const item of purchase.order.items) {
      const key = variantKey(item.name, item.options),
        mapping = map.get(key);
      if (!mapping) {
        if (!Number.isFinite(earliestCount) || at >= earliestCount)
          unmapped.set(key, { key, name: item.name, options: item.options, ...(item.category ? {category:item.category} : {}) });
        continue;
      }
      for (const component of mapping.components) {
        const row = product(component.code),
          quantity = BigInt(item.quantity) * scaledDecimal(component.units);
        if (at > through) row.incoming += quantity;
        else if (row.count && at >= row.count.at) {
          row.received += quantity;
          if (mapping.components.length === 1) {
            row.purchaseCost += BigInt(item.totalCents) * 10000n;
            row.purchaseUnits += quantity;
          } else row.unknownPurchaseCost = true;
        }
      }
    }
  }
  for (const event of events) {
    const row = products.get(event.code);
    if (
      event.warehouse === warehouse &&
      event.kind === "adjustment" &&
      row?.count &&
      event.at >= row.count.at &&
      event.at <= through
    )
      row.adjustments += scaledDecimal(event.quantity);
  }
  const cutoffDay = new Date(through - 5 * 3600000).toISOString().slice(0, 10);
  const completeDay = addDays(cutoffDay, -1);
  const demandDay = new Date(demandStart - 5 * 3600000)
    .toISOString()
    .slice(0, 10);
  const demandCovered =
    coverageGaps(demandDay, completeDay, ranges).length === 0;
  return {
    unmapped: [...unmapped.values()],
    products: [...products.values()]
      .map((row) => {
        const start = row.count
          ? new Date(row.count.at - 5 * 3600000).toISOString().slice(0, 10)
          : null;
        const gaps =
          start && start <= completeDay
            ? coverageGaps(start, completeDay, ranges)
            : [];
        const balance = row.count
          ? scaledDecimal(row.count.quantity) +
            row.received -
            row.sold +
            row.adjustments
          : null;
        const reliable =
          balance !== null && balance >= 0n && !gaps.length &&
          ![...unmapped.values()].some(item => item.category !== 'B' || /^B/i.test(row.code));
        const daily = demandCovered ? units(row.demand) / 28 : null;
        const available = balance === null ? null : units(balance);
        return {
          code: row.code,
          name: row.name,
          count: row.count,
          gaps,
          reliable,
          available,
          received: units(row.received),
          incoming: units(row.incoming),
          sold: units(row.sold),
          internal: units(row.internal),
          returned: units(row.returned),
          adjustments: units(row.adjustments),
          daily,
          daysRemaining:
            reliable && daily > 0 ? Math.max(0, available) / daily : null,
          suggested:
            reliable && daily !== null
              ? Math.max(
                  0,
                  Math.ceil(
                    daily * targetDays - available - units(row.incoming),
                  ),
                )
              : null,
          purchaseUnitCost:
            row.purchaseUnits > 0n && !row.unknownPurchaseCost
              ? Number(row.purchaseCost) / Number(row.purchaseUnits)
              : null,
          vendtyUnitCost:
            row.costUnits > 0n
              ? Number(row.cost) / Number(row.costUnits)
              : null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "es")),
  };
}

export function buildStockComparison({
  at,
  events,
  purchases,
  mappings,
  facts,
  warehouse,
  ranges,
  salesThrough,
  purchasesPending,
}) {
  const counts = new Map();
  for (const event of events) {
    if (
      event.kind !== "count" ||
      event.warehouse !== warehouse ||
      event.at !== at
    )
      continue;
    const previous = counts.get(event.code);
    if (!previous || event.createdAt > previous.createdAt)
      counts.set(event.code, event);
  }
  const priorEvents = events.filter(
    (event) => event.at < at && counts.has(event.code),
  );
  const priorPurchases = purchases.filter(
    (purchase) => purchase.order && receiptTime(purchase.order) < at,
  );
  const stock = buildStock({
    events: priorEvents,
    purchases: priorPurchases,
    mappings,
    facts,
    warehouse,
    through: at,
    ranges,
  });
  const products = new Map(stock.products.map((row) => [row.code, row]));
  const mapped = new Set(mappings.map((row) => row.key));
  return [...counts.values()].map((count) => {
    const product = products.get(count.code);
    const previous = product?.count ?? null;
    const issues = [];
    if (!previous) issues.push("Sin conteo anterior");
    else {
      if (!salesThrough || salesThrough < at || product.gaps.length)
        issues.push("Cobertura de ventas incompleta");
      if (purchasesPending) issues.push("Compras pendientes de sincronizar");
      const beverage = /^B/i.test(count.code);
      if (
        purchases.some(
          (purchase) =>
            purchase.status === "review" &&
            ((purchase.source ?? purchase.order?.source) !== "dispapeles" ||
              beverage) &&
            (!purchase.order ||
              (receiptTime(purchase.order) >= previous.at &&
                receiptTime(purchase.order) < at)),
        )
      )
        issues.push("Compras pendientes de revisión");
      if (
        priorPurchases.some(
          (purchase) =>
            purchase.status === "received" &&
            receiptTime(purchase.order) >= previous.at &&
            purchase.order.items.some(
              (item) =>
                !mapped.has(variantKey(item.name, item.options)) &&
                (item.category !== "B" || beverage),
            ),
        )
      )
        issues.push("Compras sin equivalencia");
    }
    const expected = product?.available ?? null;
    return {
      code: count.code,
      name: product?.name ?? count.code,
      count,
      previous,
      expected,
      actual: count.quantity,
      difference:
        expected === null
          ? null
          : units(scaledDecimal(count.quantity) - scaledDecimal(expected)),
      received: previous ? product.received : null,
      sold: previous ? product.sold : null,
      adjustments: previous ? product.adjustments : null,
      issues,
    };
  });
}
