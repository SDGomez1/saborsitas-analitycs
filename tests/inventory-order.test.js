import test from 'node:test';
import assert from 'node:assert/strict';
import {inventoryOrderNumber} from '../lib/inventory-order-source.mjs';
import {InventoryOrderError, parseInventoryOrder, orderHtmlPart, decodeOrderBody, MAX_ORDER_BYTES} from '../lib/inventory-order-parser.mjs';
import {sampleHtml, sampleItems, sampleMessage} from './fixtures/inventory-order.mjs';

test('extracts all 15 inventory products, 60 units and COP 455100 from the provided email structure', () => {
  const order = parseInventoryOrder(sampleHtml, '38622');
  assert.equal(order.orderNumber, '38622');
  assert.equal(order.confirmedAt, '2026-12-02T22:14:00');
  assert.equal(order.customer, 'UNIVERSIDAD NACIONAL');
  assert.equal(order.paymentMethod, 'OFFLINE');
  assert.equal(order.shippingMethod, 'Recoger en la empresa');
  assert.equal(order.quantity, 60);
  assert.equal(order.subtotalCents, 45510000);
  assert.equal(order.totalCents, 45510000);
  assert.equal(order.taxCents, 0);
  assert.equal(order.shippingCents, 0);
  assert.deepEqual(order.items, sampleItems.map(([name, options, quantity, unit, total]) => ({name, options, quantity, unitPriceCents:unit * 100, totalCents:total * 100})));
});

test('requires the exact sender and confirmation subject and supports varying order numbers', () => {
  for (const number of ['38622', '1', '987654']) {
    const message = sampleMessage(sampleHtml.replaceAll('38622', number), number);
    assert.equal(inventoryOrderNumber(message.payload), number);
    assert.equal(parseInventoryOrder(sampleHtml.replaceAll('38622', number), number).orderNumber, number);
  }
  for (const from of ['noreply@mailer.ww-api.com.evil.test', '"noreply@mailer.ww-api.com" <other@example.test>', 'other@example.test, noreply@mailer.ww-api.com', 'other@example.test, <noreply@mailer.ww-api.com>']) {
    const message = sampleMessage(); message.payload.headers[0].value = from;
    assert.equal(inventoryOrderNumber(message.payload), null);
  }
  for (const subject of ['Confirmación de pedido n°38622', 'Re: Sabrositas las arepas cuadradas Confirmación de pedido n°38622', 'Sabrositas las arepas cuadradas Pedido enviado n°38622']) {
    const message = sampleMessage(); message.payload.headers[1].value = subject;
    assert.equal(inventoryOrderNumber(message.payload), null);
  }
  const message = sampleMessage(); message.payload.headers.push(message.payload.headers[0]);
  assert.equal(inventoryOrderNumber(message.payload), null);
});

test('decodes nested MIME HTML, entities and original unprefixed CSS without reading attachments', () => {
  const message = sampleMessage(sampleHtml.replaceAll('m_-3251252771141753318', '').replace('La tóxica', 'La t&oacute;xica').replaceAll('$ ', () => '$&nbsp;'));
  const payload = {mimeType:'multipart/mixed', parts:[{mimeType:'text/html', filename:'other.html', body:{data:'wrong'}}, message.payload]};
  const body = orderHtmlPart(payload);
  assert.equal(parseInventoryOrder(decodeOrderBody(body, body.data), '38622').items[2].name, 'La tóxica');
  assert.equal(orderHtmlPart({mimeType:'message/rfc822', parts:[message.payload]}), null);
  assert.throws(() => decodeOrderBody({...body, size:body.size + 1}, body.data), InventoryOrderError);
  assert.throws(() => decodeOrderBody({...body, size:MAX_ORDER_BYTES + 1}, body.data), InventoryOrderError);
  assert.throws(() => decodeOrderBody(body, 'invalid!!!'), InventoryOrderError);
});

test('invalid order identity, dates, missing products and inconsistent totals fail closed', () => {
  for (const html of [
    sampleHtml.replace('n°38622', 'n°99999'),
    sampleHtml.replace('02/12/2026', '31/11/2026'),
    sampleHtml.replace('22:14', '25:14'),
    sampleHtml.replace('x3 ($ 33000.00)', 'x0 ($ 33000.00)'),
    sampleHtml.replace('$ 99000.00', '$ 99001.00'),
    sampleHtml.replace('x3 ($ 33000.00)', 'x3.5 ($ 33000.00)'),
    sampleHtml.replaceAll('$ 455100.00', '$ 455101.00'),
    sampleHtml.replaceAll('order-small', 'unknown'),
    sampleHtml.replace('Gratis', '$ 100.00')
  ]) assert.throws(() => parseInventoryOrder(html, '38622'), InventoryOrderError);
});
