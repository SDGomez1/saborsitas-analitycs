import test from "node:test";
import assert from "node:assert/strict";
import {
  matchOpeningInventory,
  openingInventory,
} from "../lib/inventory-opening.mjs";

test("opening list preserves all supplied quantities and matches names without fuzzy substitutions", () => {
  assert.equal(openingInventory.length, 28);
  assert.equal(
    openingInventory.reduce((sum, row) => sum + row.quantity, 0),
    190,
  );
  const rows = matchOpeningInventory([
    { code: "T", name: " LA TÓXICA " },
    { code: "T", name: "La toxica" },
    { code: "S", name: "La sexy" },
    { code: "C", name: "COCA COLA" },
    { code: "G", name: "Agua Gas" },
    { code: "B", name: "Budweiser grande" },
  ]);
  assert.equal(rows.find((row) => row.name === "Tóxica").product.code, "T");
  assert.equal(rows.find((row) => row.name === "Sexi").quantity, 6);
  assert.equal(rows.find((row) => row.name === "Sexi").product.code, "S");
  assert.equal(rows.find((row) => row.name === "Coca-Cola").product.code, "C");
  assert.equal(rows.find((row) => row.name === "Agua").status, "missing");
  assert.equal(rows.find((row) => row.name === "Budweiser").status, "missing");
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

test("production report names identify individual arepas and explicit water presentations", () => {
  const rows = matchOpeningInventory([
    { code: "A", name: "Arepa Diva" },
    { code: "B", name: "Arepa Caphichosa" },
    { code: "C", name: "AGUA BRISA PET 600ML sin gas" },
    { code: "D", name: "AGUA BRISA CON GAS 600ML" },
    { code: "E", name: "Coca Cola 400ml" },
    { code: "F", name: "Coca Cola 1,5L" },
  ]);
  assert.equal(rows.find((row) => row.name === "Diva").product.code, "A");
  assert.equal(rows.find((row) => row.name === "Caprichosa").product.code, "B");
  assert.equal(rows.find((row) => row.name === "Agua").product.code, "C");
  assert.equal(rows.find((row) => row.name === "Agua Gas").product.code, "D");
  assert.equal(rows.find((row) => row.name === "Coca-Cola").product, null);
});
