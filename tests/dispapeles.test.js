import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dispapelesInvoiceNumber, dispapelesZipParts, dispapelesPeriod} from '../lib/dispapeles-source.mjs';
import {inventoryQuery} from '../lib/inventory-order-source.mjs';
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

test('the Dispapeles search follows the current Colombia year without narrowing the existing supplier search', () => {
  const now=Date.parse('2027-01-01T04:59:59Z');
  const {year,start,end}=dispapelesPeriod(now);
  assert.equal(year,2026);
  assert.equal(start,Date.parse('2026-01-01T05:00:00Z'));
  assert.equal(end,Date.parse('2027-01-01T05:00:00Z'));
  const [existing,beverages]=inventoryQuery(now).split(' OR ');
  assert.ok(!existing.includes('after:'));
  assert.ok(beverages.includes(`after:${start/1000} before:${end/1000}`));
  assert.equal(dispapelesPeriod(now+1000).year,2027);
  assert.notEqual(inventoryQuery(now),inventoryQuery(now+1000));
});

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

test('multi-case quantities divide total bottle counts and retain the exact discounted line total', () => {
  const rows = structuredClone(tokens);
  const change = (x, y, text) => {const token=rows.find(item=>Math.abs(item.x-x)<1&&Math.abs(item.y-y)<1);assert.ok(token);token.text=text;};
  change(278.19,553.86,'3');
  change(378.39,553.14,'36');
  change(477.06,553.14,'63,522');
  change(478.79,546.9,'-12,704');
  change(544.7,188.41,'165,534');
  change(544.7,97.41,'191,595');
  const order=parseDispapelesPage(rows,number);
  assert.equal(order.items[0].quantity,3);
  assert.equal(order.items[0].unitsPerPack,12);
  assert.equal(order.items[0].totalCents,5081800);
  assert.equal(order.items[0].unitPriceCents,1693933);
  assert.equal(order.quantity,11);
  change(477.06,553.14,'63,523');
  change(544.7,188.41,'165,535');
  change(544.7,97.41,'191,596');
  assert.equal(parseDispapelesPage(rows,number).items[0].totalCents,5081900);
  change(477.06,553.14,'63,525');
  assert.throws(()=>parseDispapelesPage(rows,number),/precio/);
});

test('individual bottles, packaged units, tax markers and disclosed peso rounding retain their distinct meanings', () => {
  const bottles=structuredClone(tokens);
  const change=(rows,x,y,text)=>{const item=rows.find(item=>Math.abs(item.x-x)<1&&Math.abs(item.y-y)<1);assert.ok(item);item.text=text;};
  change(bottles,278.19,553.86,'12');
  change(bottles,323.03,553.86,'BOT');
  change(bottles,424.06,553.14,'1.765');
  change(bottles,56.4805,553.14,'** 001');
  const bottleOrder=parseDispapelesPage(bottles,number);
  assert.equal(bottleOrder.items[0].quantity,12);
  assert.equal(bottleOrder.items[0].unitsPerPack,1);
  const packs=structuredClone(tokens);
  change(packs,133,553.25,'12PACK GINGER 400ML');
  change(packs,323.03,553.86,'PAQ');
  assert.equal(parseDispapelesPage(packs,number).items[0].unitsPerPack,12);
  const rounded=structuredClone(tokens);
  change(rounded,544.7,188.41,'131,654');
  change(rounded,544.7,97.41,'157,715');
  assert.equal(parseDispapelesPage(rounded,number).roundingCents,-100);
  change(rounded,544.7,188.41,'131,645');
  change(rounded,544.7,97.41,'157,706');
  assert.throws(()=>parseDispapelesPage(rounded,number),/total/);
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

test('older PDFs use the article count when the item count is zero and allow blank assumed taxes', () => {
  const rows = structuredClone(tokens).filter(item => !(item.x >= 530 && Math.abs(item.y - 115.4) < 2));
  rows.push({text:'8', x:532, y:600.43});
  rows.find(item => /^Total/.test(item.text)).text = 'Total Ìtems: 0';
  assert.equal(parseDispapelesPage(rows, number).items.length, 8);
  rows.find(item => item.x >= 520 && Math.abs(item.y - 600.4) < 2).text = '9';
  assert.throws(() => parseDispapelesPage(rows, number), /productos esperados/);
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
  assert.equal(matchDispapelesProduct({name:'AGUA BRISA PET 600ML (24)'},catalog)?.code,'BG_25');
  assert.equal(matchDispapelesProduct({name:'AGUA BRISA GAS PET 600ML (24)'},catalog),null);
  assert.equal(matchDispapelesProduct({name:'AGUA BRISA GAS PET 600ML (24)'},[{code:'BG_24',name:'AGUA BRISA CON GAS 600ML'}])?.code,'BG_24');
  assert.equal(matchDispapelesProduct({name:'SPRITE 400 ML NR (12)'},[{code:'bg_16',name:'Sprite  400ml'}])?.code,'bg_16');
});

test('beverage receipts use invoice time and unmatched beverages do not invalidate arepa stock', () => {
  const order = parseDispapelesPage(tokens, number);
  assert.equal(receiptTime(order), Date.parse('2026-12-09T05:22:06-05:00'));
  const stock = buildStock({purchases:[{status:'received', order}], mappings:[{key:variantKey(order.items[0].name, order.items[0].options), components:[{code:'BG_10', units:12}]}], events:['BG_10', 'AA_1'].map(code => ({code, warehouse:'Main', kind:'count', quantity:0, at:localTime('2026-12-09'), createdAt:0})), facts:[], warehouse:'Main', through:localTime('2026-12-09', '12'), ranges:[{from:'2026-11-01', to:'2026-12-09'}]});
  assert.equal(stock.products.find(item => item.code === 'BG_10').received, 12);
  assert.equal(stock.products.find(item => item.code === 'AA_1').reliable, true);
  assert.equal(stock.products.find(item => item.code === 'BG_10').reliable, false);
});
