export const listingPath = "/index.php/caja/get_ajax_data_listado_cierre";
export const receiptPath =
  "/index.php/caja/imprimir_cierre_caja_nuevo_tirilla_resumen//";

function check(valid) {
  if (!valid) throw new Error("Cierre de Vendty inválido.");
}

function timestamp(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d\d-\d\d ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value) &&
    Number.isFinite(Date.parse(value.slice(0, 10))) &&
    new Date(value.slice(0, 10)).toISOString().slice(0, 10) ===
      value.slice(0, 10)
  );
}

export function validateClosure(row) {
  check(/^[1-9]\d{0,15}$/.test(row.shiftId));
  check(timestamp(row.openedAt) && timestamp(row.closedAt));
  for (const name of [row.warehouse, row.register])
    check(typeof name === "string" && name.length <= 200 && name.trim());
  for (const value of [
    row.openingCents,
    row.salesCents,
    row.reportedCents,
    row.expectedCents,
  ])
    check(Number.isSafeInteger(value) && Math.abs(value) <= 1e12);
  check(row.reportedCents >= 0);
  return row;
}

export function parseClosure(row, html) {
  check(
    Array.isArray(row) &&
      row[0] === row[12] &&
      row[13] === row[9] + "," + row[0],
  );
  const summary = html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .split("Arqueo de caja")
    .at(1);
  check(summary);
  function cents(label) {
    const parts = summary.split(label + " $ ");
    check(parts.length === 2);
    const match = parts[1].match(
      /^(-?(?:\d{1,3}(?:,\d{3})+|\d+))\.(\d{2})(?:\s|$)/,
    );
    check(match);
    return Number(match[1].replaceAll(",", "") + match[2]);
  }
  const reportedCents = cents("Valor ingresado por cajero");
  check(
    /^[\d,]+$/.test(row[9]) &&
      Math.round(reportedCents / 100) === Number(row[9].replaceAll(",", "")),
  );
  return validateClosure({
    shiftId: row[0],
    openedAt: row[1],
    closedAt: row[2],
    register: row[4],
    warehouse: row[5],
    openingCents: cents("Valor de apertura"),
    salesCents: cents("Ventas en efectivo"),
    reportedCents,
    expectedCents: cents("Total operación"),
  });
}

export async function readClosures(read, from, to) {
  const closures = [];
  let offset = 0;
  let previousId = Infinity;
  while (true) {
    const params = new URLSearchParams({
      iDisplayStart: String(offset),
      iDisplayLength: "50",
      sEcho: "1",
      iSortingCols: "1",
      iSortCol_0: "0",
      bSortable_0: "true",
      sSortDir_0: "desc",
    });
    const { aaData, iTotalDisplayRecords } = JSON.parse(
      await read(listingPath + "?" + params),
    );
    check(
      Array.isArray(aaData) &&
        aaData.length <= 50 &&
        /^\d+$/.test(iTotalDisplayRecords),
    );
    let older = false;
    for (const row of aaData) {
      check(
        Array.isArray(row) &&
          /^[1-9]\d{0,15}$/.test(row[0]) &&
          Number(row[0]) < previousId,
      );
      previousId = Number(row[0]);
      if (!row[2] || row[2] === "0000-00-00 00:00:00") continue;
      check(timestamp(row[2]));
      const day = row[2].slice(0, 10);
      if (day < from) older = true;
      if (day < from || day > to) continue;
      closures.push(parseClosure(row, await read(receiptPath + row[0])));
    }
    offset += aaData.length;
    if (older || offset >= Number(iTotalDisplayRecords)) break;
    check(aaData.length > 0);
  }
  return closures;
}
