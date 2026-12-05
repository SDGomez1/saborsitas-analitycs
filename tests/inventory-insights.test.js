import test from 'node:test';
import assert from 'node:assert/strict';
import {buildInventoryInsights, projectNextOrder, validateInventoryRange} from '../lib/inventory-insights.mjs';
import {parseInventoryOrder} from '../lib/inventory-order-parser.mjs';
import {sampleHtml} from './fixtures/inventory-order.mjs';

const range = {from:'2026-12-01', to:'2026-12-31'};
const sample = parseInventoryOrder(sampleHtml, '38622');
function purchase(number, items, day = '02', status = 'received') {
  const lines = items.map(([name, quantity, unitPriceCents, options = 'NO']) => ({name, quantity, unitPriceCents, options, totalCents:quantity * unitPriceCents}));
  const totalCents = lines.reduce((sum, item) => sum + item.totalCents, 0);
  return {status, createdAt:0, order:{...sample, orderNumber:String(number), confirmedAt:`2026-12-${day}T22:14:00`, items:lines, totalCents, subtotalCents:totalCents, shippingCents:0, taxCents:0, quantity:lines.reduce((sum, item) => sum + item.quantity, 0)}};
}

test('sample metrics reconcile 15 variants, 60 purchase units and exact money, without inventing correlations or forecasts', () => {
  const data = buildInventoryInsights([{status:'received', order:sample}], range);
  assert.equal(data.total, '455100000000');
  assert.equal(data.quantity, '60');
  assert.equal(data.orderCount, 1);
  assert.equal(data.productCount, 15);
  assert.equal(data.average, data.total);
  assert.equal(data.median, data.total);
  assert.equal(data.products.reduce((sum, row) => sum + BigInt(row.spend), 0n), BigInt(data.subtotal));
  assert.equal(data.weeks.reduce((sum, row) => sum + BigInt(row.total), 0n), BigInt(data.total));
  assert.equal(data.products[0].name, 'Cajita Navideña Sabrositas');
  assert.equal(data.products[0].quantity, '3');
  assert.equal(data.products[0].costChange, null);
  assert.equal(data.forecast, null);
  assert.deepEqual(data.associations, []);
  assert.ok(data.weeks.some(week => week.orderCount === 0));
});

test('confirmation date controls selection; review records never count and money includes shipping and tax', () => {
  const row = purchase(1, [['A', 1, 100]]);
  row.order.shippingCents = 50; row.order.taxCents = 20; row.order.totalCents = 170;
  const records = [row, purchase(2, [['B', 5, 100]], '02', 'review'), {...purchase(3, [['C', 2, 100]]), order:{...sample, confirmedAt:'2026-11-30T23:59:59'}}];
  const data = buildInventoryInsights(records, range);
  assert.equal(data.orderCount, 1);
  assert.equal(data.total, '1700000');
  assert.equal(data.subtotal, '1000000');
  assert.equal(data.shipping, '500000');
  assert.equal(data.tax, '200000');
  assert.equal(data.products[0].share, 1);
  const empty = buildInventoryInsights(records, {from:'2026-12-03', to:'2026-12-03'});
  assert.equal(empty.orderCount, 0);
  assert.equal(empty.average, null);
  assert.equal(empty.median, null);
  assert.equal(empty.topFiveShare, null);
});

test('weighted costs preserve repeated lines and options, with chronological price observations', () => {
  const first = purchase(1, [['La Diva', 1, 100], ['La Diva', 2, 100]], '02');
  const second = purchase(2, [['  la   diva ', 9, 200], ['La Diva', 1, 500, 'SI']], '03');
  const data = buildInventoryInsights([second, first], range);
  const product = data.products.find(row => row.options === 'NO');
  assert.equal(product.quantity, '12');
  assert.equal(product.orderCount, 2);
  assert.equal(product.unitCost, '1750000');
  assert.equal(product.previousCost, '1000000');
  assert.equal(product.latestCost, '2000000');
  assert.equal(product.costChange, 1);
  assert.equal(data.productCount, 2);
  const simultaneous = buildInventoryInsights([first, {...second, order:{...second.order, confirmedAt:first.order.confirmedAt}}], range);
  assert.equal(simultaneous.products.find(row => row.options === 'NO').costChange, null);
  const zero = buildInventoryInsights([purchase(1, [['A', 1, 0]], '02'), purchase(2, [['A', 1, 100]], '03')], range);
  assert.equal(zero.products[0].costChange, null);
});

test('totals retain precision beyond Number.MAX_SAFE_INTEGER and median preserves fractional cents', () => {
  const rows = [purchase(1, [['A', 1, Number.MAX_SAFE_INTEGER]], '02'), purchase(2, [['A', 1, Number.MAX_SAFE_INTEGER]], '03')];
  const data = buildInventoryInsights(rows, range);
  assert.equal(data.total, (BigInt(Number.MAX_SAFE_INTEGER) * 20000n).toString());
  assert.equal(data.average, (BigInt(Number.MAX_SAFE_INTEGER) * 10000n).toString());
  const small = buildInventoryInsights([purchase(1, [['A', 1, 1]]), purchase(2, [['A', 1, 2]])], range);
  assert.equal(small.median, '15000');
});

test('co-order associations count presence once and compare against product prevalence', () => {
  const rows = Array.from({length:10}, (_, i) => purchase(i, [['Common', 1, 100], ...(i < 5 ? [['A', 1, 100], ['A', 2, 100]] : []), ...(i < 3 ? [['B', 1, 100]] : [])]));
  const data = buildInventoryInsights(rows, range);
  assert.equal(data.associations.length, 1);
  const pair = data.associations[0];
  assert.equal(pair.count, 3);
  assert.equal(pair.a.count, 5);
  assert.equal(pair.b.count, 3);
  assert.equal(pair.support, 0.3);
  assert.equal(pair.aToB, 0.6);
  assert.equal(pair.bToA, 1);
  assert.equal(pair.lift, 2);
  assert.deepEqual(buildInventoryInsights(rows.slice(0, 9), range).associations, []);
  assert.deepEqual(buildInventoryInsights(rows.map(row => ({...row, order:{...row.order, items:row.order.items.filter(item => item.name !== 'B' || row.order.orderNumber !== '0')}})), range).associations, []);
  assert.deepEqual(buildInventoryInsights(Array.from({length:10}, (_, i) => purchase(i, [['A', 1, 100], ['B', 1, 100]])), range).associations, []);
});

test('next-order projections use prior observations, prefer a better baseline and expose empirical errors', () => {
  assert.equal(projectNextOrder(Array(12).fill(10)), null);
  const alternating = projectNextOrder(Array.from({length:13}, (_, i) => i % 2 ? 20 : 10));
  assert.equal(alternating.evaluationCount, 5);
  assert.equal(alternating.method, 'recentMean');
  assert.equal(alternating.point, '14');
  assert.equal(alternating.mae, '6');
  assert.equal(alternating.baselineMae, '10');
  assert.equal(alternating.low, '8');
  assert.equal(alternating.high, '20');
  const growing = projectNextOrder(Array.from({length:13}, (_, i) => i + 1));
  assert.equal(growing.method, 'lastOrder');
  assert.equal(growing.mae, '1');
  assert.equal(growing.point, '13');
  assert.equal(growing.low, '14');
  const constant = projectNextOrder(Array(13).fill('90071992547409910000'));
  assert.equal(constant.method, 'lastOrder');
  assert.equal(constant.point, '90071992547409910000');
  assert.equal(constant.mae, '0');
  assert.equal(constant.low, constant.high);
});

test('forecast sequence follows confirmation time and excludes review records', () => {
  const rows = Array.from({length:13}, (_, i) => purchase(i, [['A', i + 1, 100]], String(i + 1).padStart(2, '0')));
  const data = buildInventoryInsights([...rows.toReversed(), purchase(99, [['A', 9999, 100]], '30', 'review')], range);
  assert.equal(data.forecast.quantity.point, '13000000');
  assert.equal(data.forecast.total.point, '13000000');
  assert.equal(data.forecast.latestAt, '2026-12-13T22:14:00');
  assert.equal(data.forecast.quantity.evaluationCount, 5);
  const varying = Array.from({length:13}, (_, i) => purchase(i, [['A', i % 2 ? 2 : 1, 100]], String(i + 1).padStart(2, '0')));
  const fractional = buildInventoryInsights(varying, range).forecast.quantity;
  assert.equal(fractional.point, '1400000');
  assert.equal(fractional.mae, '600000');
});

test('date ranges reject invalid, reversed and unbounded periods', () => {
  for (const [from, to] of [['2026-02-30', '2026-03-02'], ['no-date', '2026-12-01'], ['2026-12-02', '2026-12-01'], ['2025-01-01', '2026-01-02']]) assert.throws(() => validateInventoryRange(from, to));
  assert.doesNotThrow(() => validateInventoryRange('2026-12-01', '2026-12-01'));
});
