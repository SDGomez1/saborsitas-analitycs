const moneyFields = new Set(["net", "cost", "profit", "discount"]);
const compare = (a, b) => (a === b ? 0 : a > b ? 1 : -1);

export function sortProductRows(rows, { key, direction }) {
  const value = (row) => {
    if (key === "name") return row.name ?? row.label ?? row.key ?? "";
    if (key === "invoiceCount") return row.invoiceCount ?? row.count ?? 0;
    if (key === "margin") return BigInt(row.net) > 0n ? row : null;
    if (moneyFields.has(key)) return BigInt(row[key] ?? "0");
    return row[key] ?? null;
  };
  return [...rows].sort((a, b) => {
    const left = value(a),
      right = value(b);
    if (left === null || right === null)
      return left === right ? 0 : left === null ? 1 : -1;
    const result =
      key === "margin"
        ? compare(
            BigInt(left.profit) * BigInt(right.net),
            BigInt(right.profit) * BigInt(left.net),
          )
        : typeof left === "string"
          ? left.localeCompare(right, "es", {
              numeric: true,
              sensitivity: "base",
            })
          : compare(left, right);
    return (
      result * (direction === "asc" ? 1 : -1) ||
      String(a.code ?? a.key ?? "").localeCompare(
        String(b.code ?? b.key ?? ""),
        "es",
        { numeric: true },
      )
    );
  });
}
