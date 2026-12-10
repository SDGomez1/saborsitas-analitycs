import yauzl from 'yauzl';
import {getDocumentProxy} from 'unpdf';
import {InventoryOrderError} from './inventory-order-parser.mjs';

export const MAX_INVOICE_BYTES = 10 * 1024 * 1024;
const requireValue = (value, message) => {
  if (!value) throw new InventoryOrderError(message);
};

export function decodeInvoiceAttachment(body, data) {
  requireValue(Number.isSafeInteger(body.size) && body.size > 0 && body.size <= MAX_INVOICE_BYTES, 'El ZIP está vacío o supera 10 MB.');
  requireValue(typeof data === 'string' && data.length <= Math.ceil(MAX_INVOICE_BYTES / 3) * 4 && /^[\w\-+/]*={0,2}$/.test(data), 'El contenido del ZIP no es válido.');
  const bytes = Buffer.from(data, 'base64url');
  requireValue(bytes.length === body.size, 'El tamaño del ZIP no coincide.');
  return bytes;
}

export async function invoicePdfFromZip(bytes) {
  requireValue(bytes.length > 0 && bytes.length <= MAX_INVOICE_BYTES, 'El ZIP está vacío o supera 10 MB.');
  try {
    return await new Promise((resolve, reject) => {
      yauzl.fromBuffer(bytes, {lazyEntries:true, validateEntrySizes:true}, (error, zip) => {
        if (error) return reject(error);
        let count = 0, expanded = 0, pdf;
        const fail = error => { zip.close(); reject(error); };
        zip.on('error', fail);
        zip.on('entry', entry => {
          expanded += entry.uncompressedSize;
          if (++count > 20 || expanded > 2 * MAX_INVOICE_BYTES || entry.isEncrypted()) return fail(Error('ZIP excede los límites.'));
          if (!/\.pdf$/i.test(entry.fileName)) return zip.readEntry();
          if (pdf || entry.uncompressedSize <= 0 || entry.uncompressedSize > MAX_INVOICE_BYTES) return fail(Error('PDF ambiguo o demasiado grande.'));
          zip.openReadStream(entry, (error, stream) => {
            if (error) return fail(error);
            const chunks = [];
            let size = 0;
            stream.on('error', fail);
            stream.on('data', chunk => {
              size += chunk.length;
              if (size > MAX_INVOICE_BYTES) { stream.destroy(); fail(Error('PDF demasiado grande.')); }
              else chunks.push(chunk);
            });
            stream.on('end', () => { pdf = Buffer.concat(chunks); zip.readEntry(); });
          });
        });
        zip.on('end', () => pdf ? resolve(pdf) : reject(Error('PDF ausente.')));
        zip.readEntry();
      });
    });
  } catch {
    throw new InventoryOrderError('No se pudo extraer un único PDF del ZIP. Revisa el archivo y su tamaño.');
  }
}

function pesos(value) {
  requireValue(/^-?(?:\d{1,3}(?:[,.]\d{3})+|\d+|0\.0)$/.test(value), 'No se reconoce un importe de la factura.');
  const cents = Number(value.replace(/[,.]/g, '')) * 100;
  requireValue(Number.isSafeInteger(cents), 'Un importe de la factura excede el límite permitido.');
  return cents;
}

export function parseDispapelesPage(tokens, invoiceNumber) {
  const all = tokens.filter(item => item.text.trim());
  const cell = (left, right, y, tolerance = 2) => {
    const rows = all.filter(item => item.x >= left && item.x < right && Math.abs(item.y - y) < tolerance);
    requireValue(rows.length === 1, 'El formato del PDF cambió; revisa la factura antes de registrarla.');
    return rows[0].text.trim();
  };
  requireValue(cell(450, 590, 751.5).replace(/\s/g, '') === invoiceNumber, 'El número de la factura PDF no coincide con el asunto.');
  requireValue(all.some(item => item.text === 'NIT 890.903.858-7'), 'El proveedor del PDF no coincide con el correo.');
  requireValue(all.some(item => /^Hoja 1 de 1$/.test(item.text)), 'La factura tiene páginas sin verificar.');
  const issued = cell(350, 490, 623.4).match(/^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2}:\d{2})$/);
  requireValue(issued, 'No se reconoce la fecha de emisión.');
  const confirmedAt = `${issued[3]}-${issued[2]}-${issued[1]}T${issued[4]}`;
  const date = new Date(`${confirmedAt}Z`);
  requireValue(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === confirmedAt, 'La fecha de emisión no es válida.');
  const count = all.find(item => /^Total [ÌÍI]tems: \d+$/.test(item.text));
  const positions = all.filter(item => item.x >= 40 && item.x < 80 && item.y > 250 && item.y < 580 && /^\*{0,2}\s*\d{3}$/.test(item.text)).sort((a, b) => b.y - a.y);
  const itemCount = count ? Number(count.text.split(':')[1]) : NaN;
  const expectedCount = itemCount === 0 ? Number(cell(520, 570, 600.4)) : itemCount;
  requireValue(positions.length > 0 && positions.length === expectedCount, 'El PDF no contiene todos los productos esperados.');
  const items = positions.map((position, index) => {
    requireValue(Number(position.text.replaceAll('*', '').trim()) === index + 1, 'Las posiciones de la factura están incompletas.');
    const y = position.y;
    const supplierCode = cell(80, 130, y), name = cell(130, 257, y), quantity = Number(cell(257, 304, y));
    const unitOfMeasure = cell(304, 353, y), packCount = Number(cell(353, 401, y));
    requireValue(/^\d+$/.test(supplierCode) && name.length <= 500 && Number.isSafeInteger(quantity) && quantity > 0 && Number.isSafeInteger(packCount) && packCount > 0, 'No se reconoce la cantidad o el producto de la factura.');
    requireValue(['CJ', 'PAQ', 'PZA', 'BOT'].includes(unitOfMeasure), 'La unidad de medida requiere revisión.');
    const packaged = ['CJ', 'PAQ'].includes(unitOfMeasure);
    const unitsPerPack = packaged ? packCount / quantity : 1;
    requireValue(Number.isSafeInteger(unitsPerPack) && unitsPerPack > 0 && (packaged || packCount === quantity), 'Las unidades totales no coinciden con la cantidad comprada.');
    const namedPack = name.match(/\((\d+)\)/) ?? name.match(/^(\d+)(?:PACK|PK)\b/);
    requireValue(!packaged || namedPack && Number(namedPack[1]) === unitsPerPack, 'La presentación no coincide con las unidades por caja.');
    const gross = pesos(cell(452, 510, y)), price = pesos(cell(401, 452, y));
    const priceDifference = BigInt(price) * BigInt(quantity) - BigInt(gross);
    const roundingLimit = quantity === 1 ? 0n : (BigInt(quantity) + 1n) * 50n;
    requireValue(priceDifference >= -roundingLimit && priceDifference <= roundingLimit, 'El precio y la cantidad de la factura no coinciden.');
    const nextY = positions[index + 1]?.y ?? 250;
    const adjustments = all.filter(item => item.x >= 452 && item.x < 510 && item.y < y - 2 && item.y > nextY + 2);
    requireValue(adjustments.every(item => /^-/.test(item.text)), 'No se reconoce un ajuste del producto.');
    const totalCents = adjustments.reduce((sum, item) => sum + pesos(item.text), gross);
    const unitPriceCents = Math.round(totalCents / quantity);
    requireValue(totalCents >= 0 && Number.isSafeInteger(unitPriceCents), 'El importe neto del producto requiere revisión.');
    return {name, options:`Dispapeles · ${supplierCode} · ${unitOfMeasure} × ${unitsPerPack}`, supplierCode, category:'B', unitOfMeasure, unitsPerPack, quantity, unitPriceCents, totalCents};
  });
  const subtotalCents = pesos(cell(530, 590, 188.4)), totalCents = pesos(cell(530, 590, 97.4));
  const taxRows = [165.4, 155.4, 145.4, 135.4, 125.4];
  if (all.some(item => item.x >= 530 && item.x < 590 && Math.abs(item.y - 115.4) < 2)) taxRows.push(115.4);
  const taxCents = taxRows.reduce((sum, y) => sum + pesos(cell(530, 590, y)), 0);
  const rounding = BigInt(subtotalCents) - items.reduce((sum, item) => sum + BigInt(item.totalCents), 0n);
  const roundingLimit = BigInt(items.length) * 100n;
  requireValue(Number.isSafeInteger(taxCents) && taxCents >= 0 && rounding >= -roundingLimit && rounding <= roundingLimit && BigInt(subtotalCents) + BigInt(taxCents) === BigInt(totalCents), 'Los productos e impuestos no coinciden con el total del PDF.');
  return {source:'dispapeles', orderNumber:invoiceNumber, confirmedAt, customer:cell(90, 300, 644.4), paymentMethod:cell(490, 590, 735.4), shippingMethod:'Fecha de emisión de factura', items, quantity:items.reduce((sum, item) => sum + item.quantity, 0), subtotalCents, shippingCents:0, taxCents, totalCents, ...(rounding ? {roundingCents:Number(rounding)} : {})};
}

export async function parseDispapelesInvoice(bytes, invoiceNumber) {
  const pdfBytes = await invoicePdfFromZip(bytes);
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(pdfBytes), {isEvalSupported:false, useWasm:false, useSystemFonts:false});
    requireValue(pdf.numPages === 1, 'La factura tiene varias páginas y requiere revisión.');
    const page = await pdf.getPage(1);
    requireValue(page.view.join(',') === '0,0,612,792' && page.rotate === 0, 'El formato del PDF requiere revisión.');
    const content = await page.getTextContent();
    requireValue(content.items.length <= 10000, 'El PDF contiene demasiado texto.');
    return parseDispapelesPage(content.items.filter(item => typeof item.str === 'string').map(item => ({text:item.str, x:item.transform[4], y:item.transform[5]})), invoiceNumber);
  } catch (error) {
    if (error instanceof InventoryOrderError) throw error;
    throw new InventoryOrderError('No se pudo leer el PDF de la factura.');
  } finally {
    if (pdf) await pdf.loadingTask.destroy();
  }
}
