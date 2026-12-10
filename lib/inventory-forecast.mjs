import { scaledDecimal } from "./analytics.mjs";
import { addDays, businessDay, coverageGaps } from "./vendty-schedule.mjs";
import {
  buildStock,
  localTime,
  receiptTime,
  variantKey,
} from "./inventory-stock.mjs";

const DAY = 86400000;
const normalize = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toUpperCase();
const weekday = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();
const round = (value) => Math.round(value * 1000000) / 1000000;

export function isForecastProduct({ code, category }) {
  const group = normalize(category);
  if (/\b(BEBIDAS?|POSTRES?|DRINKS?|DESSERTS?|COMBOS?)\b/u.test(group))
    return false;
  return (
    /^AA/u.test(normalize(code)) || group === "AA" || /\bAREPAS?\b/u.test(group)
  );
}

export function forecastDemand(series, through, days) {
  const models = ["mean", "weekdayMean", "weekdaySmooth"];
  const totals = Array(7).fill(0),
    counts = Array(7).fill(0),
    smooth = Array(7).fill(0);
  const errors = models.map(() => []);
  const cumulative = [0],
    missing = [0];
  for (const row of series) {
    cumulative.push(cumulative.at(-1) + (row.quantity ?? 0));
    missing.push(missing.at(-1) + Number(row.quantity === null));
  }
  let total = 0,
    count = 0;
  const predict = (model, w) => {
    if (model === "mean" || !counts[w]) return count ? total / count : 0;
    return model === "weekdayMean" ? totals[w] / counts[w] : smooth[w];
  };
  for (let i = 0; i < series.length; i++) {
    const row = series[i];
    if (
      count >= 14 &&
      counts.every((n) => n >= 2) &&
      i + days <= series.length &&
      missing[i + days] === missing[i]
    ) {
      const actual = cumulative[i + days] - cumulative[i];
      const startWeekday = weekday(row.day);
      models.forEach((model, index) => {
        let expected = 0;
        for (let offset = 0; offset < 7; offset++) {
          const occurrences = Math.floor(days / 7) + Number(offset < days % 7);
          expected += predict(model, (startWeekday + offset) % 7) * occurrences;
        }
        errors[index].push(actual - expected);
      });
    }
    if (row.quantity === null) continue;
    const w = weekday(row.day);
    smooth[w] = counts[w] ? 0.2 * row.quantity + 0.8 * smooth[w] : row.quantity;
    totals[w] += row.quantity;
    counts[w]++;
    total += row.quantity;
    count++;
  }
  if (count < 14 || counts.some((n) => n < 2)) return null;
  const mae = errors.map((values) =>
    values.length
      ? values.reduce((sum, error) => sum + Math.abs(error), 0) / values.length
      : null,
  );
  const evaluated = errors[0].length >= 5;
  const best = evaluated
    ? models.reduce((best, _, i) => (mae[i] < mae[best] - 1e-9 ? i : best), 0)
    : 0;
  const end = through + days * DAY;
  let demand = 0;
  for (
    let day = businessDay(through);
    localTime(day) < end;
    day = addDays(day, 1)
  ) {
    const start = localTime(day);
    const fraction =
      (Math.min(end, start + DAY) - Math.max(through, start)) / DAY;
    demand += predict(models[best], weekday(day)) * fraction;
  }
  const orderedErrors = [...errors[best]].sort((a, b) => a - b);
  const buffer = evaluated
    ? Math.max(0, orderedErrors[Math.ceil(orderedErrors.length * 0.9) - 1])
    : 0;
  return {
    method: models[best],
    demand: round(demand),
    buffer: round(buffer),
    mae: evaluated ? round(mae[best]) : null,
    baselineMae: evaluated ? round(mae[0]) : null,
    evaluations: errors[best].length,
    observedDays: count,
    evaluated,
  };
}

export function buildPurchaseForecast({ invoices, facts, context, days }) {
  const {
    settings,
    through,
    ranges,
    purchases,
    mappings,
    events,
    stale,
    hasReview,
  } = context;
  if (!settings || !through)
    throw Error(
      "Configura el inventario y sincroniza ventas y compras primero.",
    );
  if (!Number.isInteger(days) || days < 1 || days > 90)
    throw Error("La cobertura debe ser de 1 a 90 días.");
  const to = addDays(businessDay(through), -1);
  const catalog = new Map(),
    observed = new Set();
  let from = null;
  for (const invoice of invoices) {
    if (
      invoice.warehouse !== settings.warehouse ||
      localTime(invoice.day, invoice.hour) >= through
    )
      continue;
    if (invoice.day <= to) {
      observed.add(invoice.day);
      if (!from || invoice.day < from) from = invoice.day;
    }
    for (const line of invoice.lines) {
      let row = catalog.get(line.code);
      if (!row) {
        row = {
          code: line.code,
          name: line.product,
          category: line.category,
          latest: "",
          first: invoice.day,
          daily: new Map(),
        };
        catalog.set(line.code, row);
      }
      const at = `${invoice.day}T${invoice.hour}`;
      if (at >= row.latest)
        Object.assign(row, {
          name: line.product,
          category: line.category,
          latest: at,
        });
      if (invoice.day < row.first) row.first = invoice.day;
      if (invoice.day <= to)
        row.daily.set(
          invoice.day,
          (row.daily.get(invoice.day) ?? 0n) + scaledDecimal(line.quantity),
        );
    }
  }
  if (!from) throw Error("No hay días completos de ventas para esta bodega.");
  for (const range of ranges) if (range.from < from) from = range.from;
  const span = (localTime(to) - localTime(from)) / DAY + 1;
  if (span > 36600)
    throw Error(
      "El historial excede el límite de cálculo; no se usa un historial parcial.",
    );
  const calendar = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const confirmed = ranges.some(
      (range) => day >= range.from && day <= range.to,
    );
    calendar.push({ day, known: confirmed || observed.has(day), confirmed });
  }
  const stock = buildStock({
    purchases,
    mappings,
    events,
    facts,
    warehouse: settings.warehouse,
    through,
    ranges,
    targetDays: days,
  });
  const balances = new Map(stock.products.map((row) => [row.code, row]));
  for (const row of stock.products) {
    if (!catalog.has(row.code) && isForecastProduct(row))
      catalog.set(row.code, {
        code: row.code,
        name: row.name,
        category: "",
        first: null,
        daily: new Map(),
      });
  }
  const mappingByKey = new Map(mappings.map((row) => [row.key, row]));
  const incoming = new Map();
  const end = through + days * DAY;
  for (const purchase of purchases) {
    if (purchase.status !== "received" || !purchase.order) continue;
    const at = receiptTime(purchase.order);
    if (at <= through || at >= end) continue;
    for (const item of purchase.order.items) {
      for (const component of mappingByKey.get(
        variantKey(item.name, item.options),
      )?.components ?? []) {
        incoming.set(
          component.code,
          (incoming.get(component.code) ?? 0) +
            Number(item.quantity) * component.units,
        );
      }
    }
  }
  const warnings = [];
  if (stale)
    warnings.push(
      "Las ventas o compras están pendientes de actualizar. La estimación corresponde a la fecha de corte indicada.",
    );
  if (hasReview)
    warnings.push(
      "Las compras pendientes de revisión no se incluyen en las entradas previstas.",
    );
  if (coverageGaps(addDays(to, -6), to, ranges).length)
    warnings.push(
      "Hay días recientes sin cobertura confirmada; la demanda puede estar incompleta.",
    );
  if (stock.unmapped.length || stock.products.some((row) => row.gaps.length))
    warnings.push(
      "Los saldos calculados pueden estar incompletos: hay compras sin equivalencia o reportes pendientes desde el conteo base.",
    );
  if (stock.products.some((row) => row.available !== null && row.available < 0))
    warnings.push(
      "Los saldos negativos se toman como 0 para la compra; revisa sus movimientos.",
    );
  const products = [...catalog.values()]
    .filter(isForecastProduct)
    .map((row) => {
      const series = calendar
        .filter((day) => row.first !== null && day.day >= row.first)
        .map(({ day, known }) => {
          const scaled = row.daily.get(day) ?? 0n;
          if (scaled > BigInt(Number.MAX_SAFE_INTEGER) || scaled < 0n)
            throw Error("Cantidad de ventas fuera de precisión segura.");
          return { day, quantity: known ? Number(scaled) / 1000000 : null };
        });
      const projection = forecastDemand(series, through, days);
      const balance = balances.get(row.code);
      const stockAssumedZero =
        !Number.isFinite(balance?.available) || balance.available < 0;
      const stockUsed = stockAssumedZero ? 0 : balance.available;
      const pending = round(incoming.get(row.code) ?? 0);
      const reasons = [];
      if (!projection)
        reasons.push(
          "Historial insuficiente: se necesitan al menos dos observaciones de cada día de la semana.",
        );
      else if (!projection.evaluated)
        reasons.push(
          "Faltan cinco pruebas históricas completas para esta cobertura.",
        );
      const suggested = reasons.length
        ? null
        : Math.max(
            0,
            Math.ceil(
              round(
                projection.demand + projection.buffer - stockUsed - pending,
              ),
            ),
          );
      return {
        code: row.code,
        name: row.name,
        category: row.category,
        from: row.first,
        available: balance?.available ?? null,
        stockUsed,
        stockAssumedZero,
        incoming: pending,
        projection,
        suggested,
        reasons,
      };
    })
    .sort(
      (a, b) =>
        (b.suggested ?? -1) - (a.suggested ?? -1) ||
        a.name.localeCompare(b.name, "es"),
    );
  return {
    from,
    to,
    through,
    until: end,
    days,
    warehouse: settings.warehouse,
    warnings,
    assumedStockCount: products.filter((row) => row.stockAssumedZero).length,
    unknownDays: calendar.filter((day) => !day.known).length,
    unconfirmedDays: calendar.filter((day) => day.known && !day.confirmed)
      .length,
    products,
    totalSuggested: products.reduce(
      (sum, row) => sum + (row.suggested ?? 0),
      0,
    ),
    blockedCount: products.filter((row) => row.suggested === null).length,
  };
}
