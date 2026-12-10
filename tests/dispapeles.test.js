import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dispapelesInvoiceNumber, dispapelesZipParts} from '../lib/dispapeles-source.mjs';
import {decodeInvoiceAttachment, invoicePdfFromZip, parseDispapelesInvoice, parseDispapelesPage, MAX_INVOICE_BYTES} from '../lib/dispapeles-parser.mjs';
import {matchDispapelesProduct} from '../lib/dispapeles-matching.mjs';
import {buildStock, receiptTime, localTime, variantKey} from '../lib/inventory-stock.mjs';

const bytes = readFileSync(new URL('./fixtures/dispapeles.zip', import.meta.url));
const tokens = JSON.parse(readFileSync(new URL('./fixtures/dispapeles-page.json', import.meta.url), 'utf8'));
const number = 'FVNB5230770';
const payload = () => ({headers:[
  {name:'From', value:'Facturación <factura.electronica@dispapeles.com>'},
  {name:'Subject', value:`890903858;INDUSTRIA NACIONAL DE GASEOSAS S.A.S.;${number};01;INDUSTRIA NACIONAL DE GASEOSAS S.A.S.`},
]});

test('supplier validation accepts varying invoice numbers and rejects spoofed senders and other document types', () => {
  assert.equal(dispapelesInvoiceNumber(payload()), number);
  const next = payload(); next.headers[1].value = next.headers[1].value.replace(number, 'FVNB5230771');
  assert.equal(dispapelesInvoiceNumber(next), 'FVNB5230771');
  for (const sender of ['factura.electronica@dispapeles.com.evil.test', '"factura.electronica@dispapeles.com" <other@example.test>', 'factura.electronica@dispapeles.com, other@example.test']) {
    const input = payload(); input.headers[0].value = sender;
    assert.equal(dispapelesInvoiceNumber(input), null);
  }
  for (const [before, after] of [['890903858', '123'], [';01;', ';91;'], [number, '../../invoice'], ['INDUSTRIA NACIONAL', 'OTHER']]) {
    const input = payload(); input.headers[1].value = input.headers[1].value.replace(before, after);
    assert.equal(dispapelesInvoiceNumber(input), null);
  }
  const duplicate = payload(); duplicate.headers.push(duplicate.headers[0]);
  assert.equal(dispapelesInvoiceNumber(duplicate), null);
  assert.deepEqual(dispapelesZipParts({parts:[{filename:'invoice.ZIP', body:{attachmentId:'zip'}}, {mimeType:'message/rfc822', parts:[{filename:'forwarded.zip'}]}]}), [{attachmentId:'zip'}]);
});

test('ZIP PDF extraction preserves eight category B lines, discounts, case sizes and individual water units', async () => {
  const order = await parseDispapelesInvoice(bytes, number);
  assert.equal(order.items.length, 8);
  assert.equal(order.quantity, 9);
  assert.equal(order.items.reduce((sum, item) => sum + item.quantity * item.unitsPerPack, 0), 62);
  assert.equal(order.totalCents, 15771600);
  assert.equal(order.subtotalCents, 13165500);
  assert.equal(order.taxCents, 2606100);
  assert.equal(order.confirmedAt, '2026-12-09T05:22:06');
  assert.ok(order.items.every(item => item.category === 'B'));
  assert.deepEqual(order.items.map(item => item.unitsPerPack), [12, 12, 6, 6, 6, 6, 1, 12]);
  assert.equal(order.items[0].unitPriceCents, 1693900);
  assert.equal(order.items[6].quantity, 2);
  assert.deepEqual(decodeInvoiceAttachment({size:bytes.length}, bytes.toString('base64url')), bytes);
});

test('attachment validation rejects missing or ambiguous PDFs and compressed expansion beyond bounds', async () => {
  assert.throws(() => decodeInvoiceAttachment({size:MAX_INVOICE_BYTES + 1}, ''), /10 MB/);
  assert.throws(() => decodeInvoiceAttachment({size:bytes.length + 1}, bytes.toString('base64url')), /tamaño/);
  assert.throws(() => decodeInvoiceAttachment({size:2}, '!@#$'), /válido/);
  await assert.rejects(invoicePdfFromZip(Buffer.from('broken zip')), /extraer/);
  for (const [before, after] of [['invoice.pdf', 'invoice.txt'], ['invoice.xml', 'another.pdf']]) {
    const changed = Buffer.from(bytes.toString('latin1').replaceAll(before, after), 'latin1');
    await assert.rejects(invoicePdfFromZip(changed), /extraer/);
  }
  const oversized = Buffer.from(bytes);
  const central = oversized.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  oversized.writeUInt32LE(MAX_INVOICE_BYTES + 1, central + 24);
  await assert.rejects(invoicePdfFromZip(oversized), /extraer/);
  await assert.rejects(parseDispapelesInvoice(bytes, 'FVNB999'), /no coincide/);
});

test('incomplete rows, changed layouts, wrong dates and inconsistent totals require review', () => {
  for (const mutate of [
    rows => rows.filter(item => item.text !== 'FUZE NEGRO LIMON PET 400 (6)'),
    rows => rows.map(item => item.text === 'Total Ìtems: 8' ? {...item, text:'Total Ìtems: 9'} : item),
    rows => rows.map(item => item.text === '157,716' ? {...item, text:'157,715'} : item),
    rows => rows.map(item => item.text === '09.12.2026 05:22:06' ? {...item, text:'31.02.2026 05:22:06'} : item),
    rows => rows.map(item => item.text === 'CJ' ? {...item, text:'KG'} : item),
    rows => rows.map(item => ({...item, x:item.x + 100})),
  ]) assert.throws(() => parseDispapelesPage(mutate(structuredClone(tokens)), number));
});

test('matching keeps sizes, flavors and zero variants separate and never chooses ambiguous or non-B products', () => {
  const order = parseDispapelesPage(tokens, number);
  const catalog = [
    {code:'BG_10', name:'Ginger ALE 400ml'}, {code:'BG_07', name:'Coca Cola 400ml'},
    {code:'BG_03', name:'FUZE MANGO  400ML PET'}, {code:'BG_04', name:'FUZE MANZANA 400ML PET'},
    {code:'BG_23', name:'FUZE NEGRO LIMON PET 400'}, {code:'BG_25', name:'AGUA BRISA PET 600ML sin gas'},
  ];
  assert.deepEqual(order.items.map(item => matchDispapelesProduct(item, catalog)?.code ?? null), ['BG_10', 'BG_07', 'BG_03', 'BG_04', 'BG_23', null, null, null]);
  assert.equal(matchDispapelesProduct(order.items[0], [...catalog, {code:'BG_DUP', name:'Ginger ALE 400ml'}]), null);
  assert.equal(matchDispapelesProduct(order.items[0], [{code:'AA_10', name:'Ginger ALE 400ml'}]), null);
  assert.equal(matchDispapelesProduct({...order.items[1], name:'COCA-COLA 600ML PET (12)'}, catalog), null);
});

test('beverage receipts use invoice time and unmatched beverages do not invalidate arepa stock', () => {
  const order = parseDispapelesPage(tokens, number);
  assert.equal(receiptTime(order), Date.parse('2026-12-09T05:22:06-05:00'));
  const stock = buildStock({purchases:[{status:'received', order}], mappings:[{key:variantKey(order.items[0].name, order.items[0].options), components:[{code:'BG_10', units:12}]}], events:['BG_10', 'AA_1'].map(code => ({code, warehouse:'Main', kind:'count', quantity:0, at:localTime('2026-12-09'), createdAt:0})), facts:[], warehouse:'Main', through:localTime('2026-12-09', '12'), ranges:[{from:'2026-11-01', to:'2026-12-09'}]});
  assert.equal(stock.products.find(item => item.code === 'BG_10').received, 12);
  assert.equal(stock.products.find(item => item.code === 'AA_1').reliable, true);
  assert.equal(stock.products.find(item => item.code === 'BG_10').reliable, false);
});
