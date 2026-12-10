export const workspaceRoutes = {
  summary: "/",
  products: "/products",
  baskets: "/baskets",
  invoices: "/invoices",
  inventory: "/inventory",
  imports: "/imports",
  connections: "/connections",
};

export const inventoryRoutes = {
  stock: "/inventory",
  comparison: "/inventory/comparison",
  forecast: "/inventory/forecast",
  orders: "/inventory/orders",
  metrics: "/inventory/metrics",
};

export function workspaceRoute(pathname) {
  const inventoryView = Object.keys(inventoryRoutes).find(
    (key) => inventoryRoutes[key] === pathname,
  );
  if (inventoryView) return { view: "inventory", inventoryView };
  const view = Object.keys(workspaceRoutes).find(
    (key) => workspaceRoutes[key] === pathname,
  );
  return view ? { view } : null;
}

function day(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return "";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : "";
}

export function salesNavigation(searchParams) {
  const params = new URLSearchParams(searchParams);
  const choice = (key, values, fallback) =>
    values.includes(params.get(key)) ? params.get(key) : fallback;
  return {
    from: day(params.get("from")),
    to: day(params.get("to")),
    hour: choice(
      "hour",
      Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0")),
      "",
    ),
    warehouse: (params.get("warehouse") ?? "").slice(0, 200),
    payment: (params.get("payment") ?? "").slice(0, 200),
    scope: choice("scope", ["all", "external", "internal"], "all"),
    comparison: choice("comparison", ["previous", "none"], "previous"),
    breakdown: choice("breakdown", ["none", "warehouse", "payment"], "none"),
    interval: choice("interval", ["day", "week", "month"], ""),
    product: (params.get("product") ?? "").slice(0, 200),
    invoice: (params.get("invoice") ?? "").slice(0, 100),
  };
}

export function workspaceHref(pathname, searchParams, changes = {}) {
  const values = { ...salesNavigation(searchParams), ...changes };
  const defaults = { scope: "all", comparison: "previous", breakdown: "none" };
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (key === "product" && pathname !== "/products") continue;
    if (key === "invoice" && pathname !== "/invoices") continue;
    if (value && value !== defaults[key]) params.set(key, value);
  }
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ""}`;
}
