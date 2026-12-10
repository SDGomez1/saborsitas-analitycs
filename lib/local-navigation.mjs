export const localViews = [
  "summary",
  "time",
  "products",
  "baskets",
  "payments",
  "invoices",
  "quality",
];

export function localViewFromSegments(segments = []) {
  if (!segments.length) return "summary";
  return segments.length === 1 && localViews.includes(segments[0]) && segments[0] !== "summary"
    ? segments[0]
    : null;
}

function validDay(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

export function readLocalNavigation(params, initial, bounds) {
  const day = (key) => {
    const value = params.get(key);
    return validDay(value) && value >= bounds.from && value <= bounds.to
      ? value
      : initial[key];
  };
  let from = day("from");
  let to = day("to");
  if (from > to) [from, to] = [initial.from, initial.to];
  const hour = params.get("hour") ?? "";
  const scope = params.get("scope") ?? "all";
  const productSort = params.get("sort") ?? "net";
  return {
    filters: {
      from,
      to,
      hour: /^(?:[01]\d|2[0-3])$/.test(hour) ? hour : "",
      warehouse: params.get("warehouse") ?? "",
      payment: params.get("payment") ?? "",
      scope: ["all", "internal", "external"].includes(scope) ? scope : "all",
    },
    search: params.get("search") ?? "",
    invoiceSearch: params.get("invoiceSearch") ?? "",
    selected: params.get("invoice") ?? "",
    pairKey: params.get("pair") ?? "",
    productCategory: params.get("category") ?? "",
    productSort: ["net", "profit", "margin", "quantity"].includes(productSort)
      ? productSort
      : "net",
  };
}

export function localHref(view, source = "", changes = {}) {
  if (!localViews.includes(view)) throw new Error("Unknown local report view");
  const params = new URLSearchParams(source);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === undefined || value === "") params.delete(key);
    else params.set(key, String(value));
  }
  const query = params.toString();
  return `${view === "summary" ? "/local" : `/local/${view}`}${query ? `?${query}` : ""}`;
}
