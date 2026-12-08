const number = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const quantity = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 6 });
const date = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function formatMoney(value) {
  if (value === null || value === undefined) return "Sin datos";
  const amount = BigInt(value);
  const cents = ((amount < 0n ? -amount : amount) + 5000n) / 10000n;
  if (amount !== 0n && (amount < 0n ? -amount : amount) < 10000n)
    return `Menos de $ 0,01${amount < 0n ? " (negativo)" : ""}`;
  return `${amount < 0n ? "-" : ""}$ ${number.format(cents / 100n)},${String(cents % 100n).padStart(2, "0")}`;
}

export const formatNumber = (value) => number.format(value);
export const formatProductName = (value) =>
  value.replace(/\bcaphichosa\b/gi, "Caprichosa");
export const formatQuantity = (value) => quantity.format(value);
export const formatPercent = (value) =>
  typeof value === "number" && Number.isFinite(value)
    ? `${number.format(value * 100)} %`
    : "Sin datos";
export const formatDay = (day) => date.format(new Date(`${day}T12:00:00Z`));
