import { divideRounded, scaledDecimal } from "./analytics.mjs";

const share = (part, whole) =>
  BigInt(whole) > 0n
    ? Number((BigInt(part) * 1000000n) / BigInt(whole)) / 1000000
    : null;
const descending = (key) => (a, b) =>
  BigInt(a[key]) === BigInt(b[key])
    ? String(a.key).localeCompare(String(b.key))
    : BigInt(a[key]) > BigInt(b[key])
      ? -1
      : 1;

export function buildRestaurantInsights(data, filters = {}) {
  const count = data.invoiceCount ?? data.count ?? 0;
  const total = data.totals;
  const products = (data.products ?? []).map((product) => ({
    ...product,
    contribution:
      product.quantity > 0
        ? divideRounded(
            BigInt(product.profit) * 1000000n,
            scaledDecimal(product.quantity),
          ).toString()
        : null,
    costNeedsReview: BigInt(product.cost) <= 0n,
  }));
  const byContribution = [...products].sort(descending("profit"));
  const hours = (data.hourly ?? [])
    .filter((hour) => (hour.invoiceCount ?? hour.count) > 0)
    .map((hour) => ({ ...hour, count: hour.invoiceCount ?? hour.count }));
  const peakCount = Math.max(0, ...hours.map((hour) => hour.count));
  const peakHours = filters.hour
    ? []
    : hours.filter((hour) => hour.count === peakCount);
  const productMap = new Map(
    products.map((product) => [product.code ?? product.key, product]),
  );
  const pairs = (data.baskets ?? [])
    .map((pair) => {
      const base = productMap.get(pair.codes[0]);
      const complement = productMap.get(pair.codes[1]);
      if (
        !base ||
        !complement ||
        pair.count <= 0 ||
        pair.count > base.invoiceCount ||
        pair.count > complement.invoiceCount
      )
        return null;
      return {
        ...pair,
        base,
        complement,
        baseCount: base.invoiceCount,
        withoutComplement: base.invoiceCount - pair.count,
        attachment: pair.count / base.invoiceCount,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  return {
    count,
    costShare: share(total.cost, total.net),
    contributionShare: share(total.profit, total.net),
    netAverage:
      count > 0
        ? divideRounded(BigInt(total.net), BigInt(count)).toString()
        : null,
    grossAverage: count > 0 ? data.average : null,
    activeDays: data.activeDays ?? 0,
    unobservedDays: (data.daily ?? []).filter(
      (day) => (day.invoiceCount ?? day.count) === 0,
    ).length,
    peakHours,
    peakShare: count > 0 && peakHours.length ? peakCount / count : null,
    products,
    topContributors: byContribution
      .filter((product) => BigInt(product.profit) > 0n)
      .slice(0, 5),
    lossProducts: byContribution
      .filter((product) => BigInt(product.profit) < 0n)
      .reverse(),
    costReviewProducts: products.filter((product) => product.costNeedsReview),
    pairs,
    discountFrequency: count > 0 ? data.discountedCount / count : null,
    lossFrequency: count > 0 ? data.lossCount / count : null,
  };
}
