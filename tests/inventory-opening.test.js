import test from "node:test";
import assert from "node:assert/strict";
import {
  matchOpeningInventory,
  openingInventory,
  openingDay,
} from "../lib/inventory-opening.mjs";

test("opening list preserves all supplied quantities and matches names without fuzzy substitutions", () => {
  assert.equal(openingDay, "2026-12-07");
  assert.equal(openingInventory.length, 19);
  assert.equal(
    openingInventory.reduce((sum, row) => sum + row.quantity, 0),
    86,
  );
  const rows = matchOpeningInventory([
    { code: "T", name: " LA TÓXICA " },
    { code: "T", name: "La toxica" },
    { code: "S", name: "La sexy" },
    { code: "L", name: "La Luchona" },
  ]);
  assert.equal(rows.find((row) => row.name === "Tóxica").product.code, "T");
  assert.equal(rows.find((row) => row.name === "Sexi").quantity, 6);
  assert.equal(rows.find((row) => row.name === "Sexi").product.code, "S");
  assert.equal(rows.find((row) => row.name === "Luchonas").product.code, "L");
  assert.equal(rows.find((row) => row.name === "Luchonas").quantity, 3);
});

test("ambiguous codes are omitted instead of assigning one count to multiple products", () => {
  const rows = matchOpeningInventory([
    { code: "A", name: "Diva" },
    { code: "B", name: "La Diva" },
  ]);
  assert.equal(rows[0].status, "ambiguous");
  assert.equal(rows[0].product, null);
  const renamed = matchOpeningInventory([
    { code: "A", name: "Diva" },
    { code: "A", name: "Patrona" },
  ]);
  assert.equal(renamed.find((row) => row.name === "Diva").status, "ambiguous");
  assert.equal(renamed.find((row) => row.name === "Patrona").product, null);
});

test("production report names identify individual arepas without guessing ambiguous codes", () => {
  const rows = matchOpeningInventory([
    { code: "A", name: "Arepa Diva" },
    { code: "B", name: "Arepa Caphichosa" },
    { code: "C", name: "La Luchona" },
    { code: "D", name: "La Luchona" },
  ]);
  assert.equal(rows.find((row) => row.name === "Diva").product.code, "A");
  assert.equal(rows.find((row) => row.name === "Caprichosa").product.code, "B");
  assert.equal(rows.find((row) => row.name === "Luchonas").status, "ambiguous");
});
