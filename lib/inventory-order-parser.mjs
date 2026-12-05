import {parseDocument, DomUtils} from 'htmlparser2';

export const MAX_ORDER_BYTES = 1024 * 1024;

export class InventoryOrderError extends Error {}

function requireValue(condition, message) {
  if (!condition) throw new InventoryOrderError(message);
}

function text(node) {
  if (['script', 'style', 'strike', 's', 'del'].includes(node.name)) return '';
  if (node.type === 'text') return node.data;
  const value = (node.children ?? []).map(text).join('');
  return ['br', 'td', 'tr', 'table', 'div', 'p'].includes(node.name) ? `${value}\n` : value;
}

const clean = node => text(node).replace(/\s+/gu, ' ').trim();
const elements = (node, name) => DomUtils.findAll(item => item.name === name, node.children ?? []);

function cents(value) {
  const match = value.trim().match(/^\$\s*(\d+)(?:\.(\d{2}))?$/);
  requireValue(match, 'No se reconoce un importe del pedido.');
  const amount = Number(match[1]) * 100 + Number(match[2] ?? 0);
  requireValue(Number.isSafeInteger(amount), 'Un importe del pedido excede el límite permitido.');
  return amount;
}

export function orderHtmlPart(payload) {
  if (!payload || payload.filename || payload.mimeType === 'message/rfc822') return null;
  if (payload.mimeType === 'text/html' && payload.body) return payload.body;
  for (const part of payload.parts ?? []) {
    const found = orderHtmlPart(part);
    if (found) return found;
  }
  return null;
}

export function decodeOrderBody(body, data) {
  requireValue(Number.isSafeInteger(body.size) && body.size > 0 && body.size <= MAX_ORDER_BYTES, 'El contenido del pedido está vacío o supera 1 MB.');
  requireValue(typeof data === 'string' && data.length <= Math.ceil(MAX_ORDER_BYTES / 3) * 4 && /^[\w\-+/]*={0,2}$/.test(data), 'El contenido del pedido no es válido.');
  const bytes = Buffer.from(data, 'base64url');
  requireValue(bytes.length === body.size, 'El tamaño del contenido del pedido no coincide.');
  try { return new TextDecoder('utf-8', {fatal:true}).decode(bytes); }
  catch { throw new InventoryOrderError('El pedido no está codificado en UTF-8.'); }
}

export function parseInventoryOrder(html, orderNumber) {
  requireValue(typeof html === 'string' && Buffer.byteLength(html) <= MAX_ORDER_BYTES, 'El contenido del pedido supera 1 MB.');
  const document = parseDocument(html);
  const content = clean(document);
  const confirmation = content.match(/Tu pedido n[°º]\s*(\d+) se ha confirmado en (\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})\./u);
  requireValue(confirmation && confirmation[1] === orderNumber, 'El número o la fecha del pedido no coincide con el asunto.');
  const [, , day, month, year, hour, minute] = confirmation;
  const confirmedAt = `${year}-${month}-${day}T${hour}:${minute}:00`;
  const date = new Date(`${confirmedAt}Z`);
  requireValue(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === confirmedAt, 'La fecha de confirmación no es válida.');
  const customer = content.match(/Hola (.+?),\s*Gracias por tu pedido\s*!/u)?.[1];
  requireValue(customer && customer.length <= 500, 'No se reconoce el destinatario del pedido.');
  const rows = elements(document, 'tr').map(row => row.children.filter(child => child.name === 'td').map(clean));
  const methodIndex = rows.findIndex(row => row.filter(Boolean).join('|') === 'MÉTODO DE PAGO|MÉTODO DE ENVÍO');
  const methods = rows[methodIndex + 1]?.filter(Boolean);
  requireValue(methodIndex >= 0 && methods?.length === 2, 'No se reconocen los métodos de pago y envío.');
  const tables = elements(document, 'table').filter(table => (table.attribs.class ?? '').split(/\s+/).some(name => name.endsWith('order-small')));
  requireValue(tables.length > 0 && tables.length <= 200, 'No se reconocen los productos del pedido.');
  const items = tables.map(table => {
    const name = elements(table, 'b')[0];
    const productName = name ? clean(name) : '';
    const details = clean(table);
    const options = details.match(/Opciones:\s*(.*?)\s+x\d/u)?.[1];
    const cells = elements(table, 'td').filter(cell => !(cell.children ?? []).some(child => child.name === 'table') && elements(cell, 'table').length === 0);
    const quantityCells = cells.filter(cell => /^x\d/u.test(clean(cell)));
    requireValue(productName && productName.length <= 500 && quantityCells.length === 1, 'No se reconoce un producto del pedido.');
    const quantityCell = quantityCells[0];
    const match = clean(quantityCell).match(/^x(\d+)\s*(?:\((\$\s*\d+(?:\.\d{2})?)\))?$/u);
    requireValue(match, `No se reconoce la cantidad de ${productName}.`);
    const quantity = Number(match[1]);
    requireValue(Number.isSafeInteger(quantity) && quantity > 0, `La cantidad de ${productName} no es válida.`);
    const priceCells = quantityCell.parent.children.filter(child => child.name === 'td' && child !== quantityCell);
    requireValue(priceCells.length === 1, `No se reconoce el total de ${productName}.`);
    const totalCents = cents(clean(priceCells[0]));
    const unitPriceCents = match[2] ? cents(match[2]) : totalCents / quantity;
    requireValue(Number.isSafeInteger(unitPriceCents) && Number.isSafeInteger(unitPriceCents * quantity) && unitPriceCents * quantity === totalCents, `El total de ${productName} no coincide con su cantidad y precio.`);
    return {name:productName, options:options ?? '', quantity, unitPriceCents, totalCents};
  });
  function total(label, free = false) {
    const matches = rows.map(row => row.filter(Boolean)).filter(row => row.length === 2 && row[0] === label);
    requireValue(matches.length === 1, `No se reconoce ${label} del pedido.`);
    return free && matches[0][1] === 'Gratis' ? 0 : cents(matches[0][1]);
  }
  const subtotalCents = total('Total parcial'), shippingCents = total('Envío', true), taxCents = total('Impuesto (Excl)'), totalCents = total('Total');
  const quantity = items.reduce((sum, item) => sum + item.quantity, 0);
  requireValue(Number.isSafeInteger(quantity) && items.reduce((sum, item) => sum + BigInt(item.totalCents), 0n) === BigInt(subtotalCents), 'Los productos no coinciden con el total parcial.');
  requireValue(BigInt(subtotalCents) + BigInt(shippingCents) + BigInt(taxCents) === BigInt(totalCents), 'El total del pedido no coincide con sus importes.');
  return {orderNumber, confirmedAt, customer, paymentMethod:methods[0], shippingMethod:methods[1], items, quantity, subtotalCents, shippingCents, taxCents, totalCents};
}
