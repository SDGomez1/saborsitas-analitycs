import { divideRounded } from "./analytics.mjs";
import { addDays } from "./vendty-schedule.mjs";

const normalize = (value) =>
  value
    .normalize("NFC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("es-CO");
const money = (cents) => BigInt(cents) * 10000n;
const ratio = (a, b) =>
  b === 0n ? null : Number((a * 100000000n) / b) / 100000000;
const compare = (a, b) => (a === b ? 0 : a > b ? 1 : -1);

export function validateInventoryRange(from, to) {
  for (const day of [from, to]) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") ||
      !Number.isFinite(Date.parse(day)) ||
      new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day
    )
      throw Error("Selecciona fechas válidas.");
  }
  if (from > to || (Date.parse(to) - Date.parse(from)) / 86400000 >= 366)
    throw Error(
      "Selecciona un período de hasta 366 días, con la fecha inicial antes de la final.",
    );
}

export function projectNextOrder(input) {
  if (input.length < 13) return null;
  const values = input.map(BigInt);
  const average = (rows) =>
    divideRounded(
      rows.reduce((sum, value) => sum + value, 0n),
      BigInt(rows.length),
    );
  const absolute = (value) => (value < 0n ? -value : value);
  const recentErrors = [],
    lastErrors = [];
  for (let i = 8; i < values.length; i++) {
    recentErrors.push(values[i] - average(values.slice(i - 5, i)));
    lastErrors.push(values[i] - values[i - 1]);
  }
  const recentLoss = recentErrors.reduce(
    (sum, value) => sum + absolute(value),
    0n,
  );
  const lastLoss = lastErrors.reduce((sum, value) => sum + absolute(value), 0n);
  const recent = recentLoss < lastLoss;
  const errors = recent ? recentErrors : lastErrors;
  const point = recent ? average(values.slice(-5)) : values.at(-1);
  const low =
    point + errors.reduce((min, value) => (value < min ? value : min));
  const high =
    point + errors.reduce((max, value) => (value > max ? value : max));
  return {
    method: recent ? "recentMean" : "lastOrder",
    point: point.toString(),
    low: (low < 0n ? 0n : low).toString(),
    high: (high < 0n ? 0n : high).toString(),
    mae: average(errors.map(absolute)).toString(),
    baselineMae: average(lastErrors.map(absolute)).toString(),
    evaluationCount: errors.length,
  };
}

export function buildInventoryInsights(records, { from, to }) {
  validateInventoryRange(from, to);
  const orders = records
    .filter(
      (row) =>
        row.status === "received" &&
        row.order &&
        row.order.confirmedAt.slice(0, 10) >= from &&
        row.order.confirmedAt.slice(0, 10) <= to,
    )
    .map((row) => row.order)
    .sort(
      (a, b) =>
        a.confirmedAt.localeCompare(b.confirmedAt) ||
        a.orderNumber.localeCompare(b.orderNumber, "en", { numeric: true }),
    );
  const products = new Map(),
    weeks = new Map(),
    baskets = [];
  let total = 0n,
    subtotal = 0n,
    shipping = 0n,
    tax = 0n,
    quantity = 0n;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    const start = addDays(day, -((weekday + 6) % 7));
    if (!weeks.has(start))
      weeks.set(start, {
        start,
        from: day,
        to: day,
        total: 0n,
        quantity: 0n,
        orderCount: 0,
      });
    weeks.get(start).to = day;
  }
  for (const order of orders) {
    const orderTotal = money(order.totalCents);
    total += orderTotal;
    subtotal += money(order.subtotalCents);
    shipping += money(order.shippingCents);
    tax += money(order.taxCents);
    quantity += BigInt(order.quantity);
    const day = order.confirmedAt.slice(0, 10),
      weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    const week = weeks.get(addDays(day, -((weekday + 6) % 7)));
    week.total += orderTotal;
    week.quantity += BigInt(order.quantity);
    week.orderCount++;
    const basket = new Set();
    for (const item of order.items) {
      const key = JSON.stringify([
        normalize(item.name),
        normalize(item.options),
      ]);
      if (!products.has(key))
        products.set(key, {
          key,
          name: item.name,
          options: item.options,
          quantity: 0n,
          spend: 0n,
          orderCount: 0,
          prices: new Map(),
        });
      const product = products.get(key),
        spend = money(item.totalCents),
        units = BigInt(item.quantity);
      product.quantity += units;
      product.spend += spend;
      if (!basket.has(key)) product.orderCount++;
      basket.add(key);
      const price = product.prices.get(order.confirmedAt) ?? {
        at: order.confirmedAt,
        spend: 0n,
        quantity: 0n,
      };
      price.spend += spend;
      price.quantity += units;
      product.prices.set(order.confirmedAt, price);
    }
    baskets.push(basket);
  }
  const ranked = [...products.values()].sort(
    (a, b) => compare(b.spend, a.spend) || a.key.localeCompare(b.key),
  );
  const topFiveSpend = ranked
    .slice(0, 5)
    .reduce((sum, product) => sum + product.spend, 0n);
  const productRows = ranked.map((product) => {
    const observations = [...product.prices.values()];
    const latest = observations.at(-1),
      previous = observations.at(-2);
    const latestCost = divideRounded(latest.spend, latest.quantity);
    const previousCost = previous
      ? divideRounded(previous.spend, previous.quantity)
      : null;
    return {
      key: product.key,
      name: product.name,
      options: product.options,
      quantity: product.quantity.toString(),
      spend: product.spend.toString(),
      orderCount: product.orderCount,
      share: ratio(product.spend, subtotal),
      unitCost: divideRounded(product.spend, product.quantity).toString(),
      latestAt: latest.at,
      latestCost: latestCost.toString(),
      previousAt: previous?.at ?? null,
      previousCost: previousCost?.toString() ?? null,
      costChange: previous
        ? ratio(
            latest.spend * previous.quantity - previous.spend * latest.quantity,
            previous.spend * latest.quantity,
          )
        : null,
    };
  });
  const associations = [];
  const candidates = ranked
    .filter(
      (product) =>
        product.orderCount >= 3 && product.orderCount < orders.length,
    )
    .slice(0, 50);
  if (orders.length >= 10) {
    const candidateKeys = new Set(candidates.map((product) => product.key)),
      pairCounts = new Map();
    for (const basket of baskets) {
      const keys = [...basket].filter((key) => candidateKeys.has(key)).sort();
      for (let a = 0; a < keys.length; a++)
        for (let b = a + 1; b < keys.length; b++) {
          const key = JSON.stringify([keys[a], keys[b]]);
          pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
        }
    }
    for (const [key, count] of pairCounts) {
      const [a, b] = JSON.parse(key).map((item) => products.get(item));
      const lift = (count * orders.length) / (a.orderCount * b.orderCount);
      if (count < 3 || lift <= 1 + 1e-12) continue;
      associations.push({
        key,
        a: { name: a.name, options: a.options, count: a.orderCount },
        b: { name: b.name, options: b.options, count: b.orderCount },
        count,
        support: count / orders.length,
        aToB: count / a.orderCount,
        bToA: count / b.orderCount,
        lift,
      });
    }
    associations.sort(
      (a, b) =>
        b.count - a.count || b.lift - a.lift || a.key.localeCompare(b.key),
    );
  }
  const orderedAmounts = orders
    .map((order) => money(order.totalCents))
    .sort(compare);
  const median = orders.length
    ? divideRounded(
        orderedAmounts[Math.floor((orders.length - 1) / 2)] +
          orderedAmounts[Math.floor(orders.length / 2)],
        2n,
      )
    : null;
  return {
    from,
    to,
    orderCount: orders.length,
    productCount: products.size,
    total: total.toString(),
    subtotal: subtotal.toString(),
    shipping: shipping.toString(),
    tax: tax.toString(),
    quantity: quantity.toString(),
    average: orders.length
      ? divideRounded(total, BigInt(orders.length)).toString()
      : null,
    median: median?.toString() ?? null,
    topFiveShare: ratio(topFiveSpend, subtotal),
    products: productRows,
    weeks: [...weeks.values()].map((week) => ({
      ...week,
      total: week.total.toString(),
      quantity: week.quantity.toString(),
    })),
    associations: associations.slice(0, 10),
    associationProductLimit: 50,
    forecast:
      orders.length < 13
        ? null
        : {
            orderCount: orders.length,
            latestAt: orders.at(-1).confirmedAt,
            quantity: projectNextOrder(
              orders.map((order) => BigInt(order.quantity) * 1000000n),
            ),
            total: projectNextOrder(
              orders.map((order) => money(order.totalCents)),
            ),
          },
    firstAt: orders[0]?.confirmedAt ?? null,
    latestAt: orders.at(-1)?.confirmedAt ?? null,
  };
}
