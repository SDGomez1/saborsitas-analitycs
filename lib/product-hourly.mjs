export function rankHourlyProducts(rows = [], order = "quantity") {
  return rows
    .map((row) => ({
      ...row,
      products: [...row.products].sort((a, b) => {
        const left = order === "net" ? BigInt(a.net) : a.quantity;
        const right = order === "net" ? BigInt(b.net) : b.quantity;
        return left === right
          ? String(a.code).localeCompare(String(b.code))
          : left > right
            ? -1
            : 1;
      }),
    }))
    .sort((a, b) => a.hour.localeCompare(b.hour));
}
