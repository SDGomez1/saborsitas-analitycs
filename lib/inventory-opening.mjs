export const openingDay = "2026-12-04";

export const openingInventory = [
  ["Diva", 2],
  ["Tóxica", 8],
  ["Patrona", 9],
  ["Caprichosa", 4],
  ["Compinche", 3],
  ["Churra", 6],
  ["Difícil", 5],
  ["Infiel", 6],
  ["Creída", 6],
  ["Sumisa", 2],
  ["Soltera", 2],
  ["Coqueta", 3],
  ["Luchonas", 3],
  ["Sexi", 6],
  ["Picante", 3],
  ["Gomela", 1],
  ["Consentida", 3],
  ["Sencilla", 4],
  ["Fácil", 3],
  ["Coca-Cola", 22],
  ["Ginger", 3],
  ["Sprite", 14],
  ["Soda", 8],
  ["Agua Gas", 16],
  ["Agua", 10],
  ["Heineken", 10],
  ["Club", 12],
  ["Budweiser", 16],
].map(([name, quantity]) => ({
  name: String(name),
  quantity: Number(quantity),
}));

const nameKey = (name) =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[-\s]+/g, " ")
    .trim()
    .replace(/^arepa /, "")
    .replace(/^la /, "")
    .replace(/^caphichosa$/, "caprichosa")
    .replace(/^ginger ale 400ml$/, "ginger")
    .replace(/^sprite 400ml$/, "sprite")
    .replace(/^agua brisa pet 600ml sin gas$/, "agua")
    .replace(/^agua brisa con gas 600ml$/, "agua gas")
    .replace(/^sexy$/, "sexi");

export function matchOpeningInventory(catalog) {
  const rows = openingInventory.map((item) => {
    const matches = [
      ...new Map(
        catalog
          .filter((row) => nameKey(row.name) === nameKey(item.name))
          .map((row) => [row.code, row]),
      ).values(),
    ];
    return {
      ...item,
      product: matches.length === 1 ? matches[0] : null,
      status:
        matches.length === 1
          ? "matched"
          : matches.length
            ? "ambiguous"
            : "missing",
    };
  });
  return rows.map((row) =>
    row.product &&
    rows.some(
      (other) => other !== row && other.product?.code === row.product.code,
    )
      ? { ...row, product: null, status: "ambiguous" }
      : row,
  );
}
