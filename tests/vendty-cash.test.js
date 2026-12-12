import test from "node:test";
import assert from "node:assert/strict";
import {
  listingPath,
  receiptPath,
  parseClosure,
  readClosures,
} from "../lib/vendty-cash.mjs";
import { permittedPosRequest } from "../lib/vendty-browser.mjs";
import { cashDays } from "../lib/cash-comparison.mjs";

const listing = (id, day) => [
  id,
  day + " 09:00:00",
  day + " 18:00:00",
  "",
  "Caja",
  "Local",
  "150,000",
  "246,501",
  "1,163,503",
  "420,000",
  "900",
  "1",
  id,
  "420,000," + id,
  "",
];
const receipt = `Total de ventas $ 1,013,503.00 <h3>Arqueo de caja</h3>
  <td>Valor ingresado por cajero</td><td>$ 420,000.00</td>
  (+) Ventas en efectivo $ 246,501.50 (+) Valor de apertura $ 150,000.00
  (-) Total gastos $ 900.00 Total operación $ 395,601.50`;
const day = "2026-12-11";
const shift = parseClosure(listing("1", day), receipt);

test("cash reads are restricted to the Vendty listing and numeric read-only receipts", () => {
  for (const path of [listingPath, receiptPath + "14"]) {
    assert.equal(permittedPosRequest("GET", path), true);
    assert.equal(permittedPosRequest("POST", path), false);
  }
  for (const path of [
    receiptPath + "1/2",
    receiptPath + "0",
    receiptPath + "14?x=1",
    "/index.php/caja/re_apertura//14",
  ])
    assert.equal(permittedPosRequest("GET", path), false);
});

test("paged listing reads only closing dates in the run and uses cash receipt values", async () => {
  const calls = [];
  const rows = await readClosures(
    async (url) => {
      calls.push(url);
      if (url === receiptPath + "1") return receipt;
      const first = url.includes("iDisplayStart=0");
      return JSON.stringify({
        iTotalDisplayRecords: "2",
        aaData: [first ? listing("2", "2026-12-12") : listing("1", day)],
      });
    },
    day,
    day,
  );
  assert.equal(calls.length, 3);
  assert.deepEqual(rows, [shift]);
  assert.equal(shift.salesCents, 24650150);
  assert.equal(shift.expectedCents, 39560150);
  assert.equal(shift.reportedCents, 42000000);
  for (const bad of [
    "<html>login</html>",
    receipt.replace("420,000", "421,000"),
    receipt.replace("246,501.50", "bad"),
  ])
    assert.throws(() => parseClosure(listing("1", day), bad));
});

test("daily balances include movements, distinguish missing shifts and preserve an explicit zero", () => {
  const second = {
    ...shift,
    shiftId: "2",
    expectedCents: 2500000,
    reportedCents: 0,
  };
  const [total, missing] = cashDays([shift, second], "2026-12-10", day);
  assert.equal(total.difference, -60150);
  assert.equal(total.salesCents, 49300300);
  assert.equal(total.reportedCents, 42000000);
  assert.equal(total.shifts[1].difference, -2500000);
  assert.equal(missing.difference, null);
  assert.equal(missing.salesCents, null);
  const [pending] = cashDays(
    [shift, { ...second, closedAt: day + " 00:00:00" }],
    day,
    day,
  );
  assert.equal(pending.reportedCents, null);
  assert.equal(pending.difference, null);
  assert.equal(pending.shifts[1].reportedCents, 0);
});
