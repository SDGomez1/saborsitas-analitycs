import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {amount,SCALE,sum,importTransactions,buildInvoices,analyzeTransactions,datesBetween} from '../lib/transactions-model.js';

const data=JSON.parse(fs.readFileSync(new URL('../data/transactions.json',import.meta.url)));
const source=JSON.parse(fs.readFileSync(new URL('../data/transactions-source.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
const filters={from:data.from,to:data.to,hour:'',warehouse:'',payment:'',scope:'all'};
const a=analyzeTransactions(data,filters);
test('uses only the transaction workbook and reconciles its footer',()=>{
  assert.deepEqual(importTransactions(source),data);
  assert.equal(data.rows.length,978);
  assert.equal(a.invoices.length,497);
  assert.equal(a.totals.quantity,1114);
  assert.equal(a.products.length,43);
  assert.equal(a.totals.cost,5911066*SCALE);
  assert.ok(Math.abs(a.totals.gross-data.footer.gross)<=978);
  assert.equal(a.totals.returned,0);
  assert.equal(data.footer.tips,0);
  assert.equal(a.totals.profit,a.totals.net-a.totals.cost);
  assert.ok(Number.isSafeInteger(a.totals.gross));
});
test('preserves repeated lines and uses invoice keys scoped to warehouse',()=>{
  const i=a.invoices.find(i=>i.number==='CQP3173');
  assert.equal(i.lines.length,2);
  assert.equal(i.lines[0].code,i.lines[1].code);
  assert.notEqual(i.lines[0].id,i.lines[1].id);
  assert.equal(i.quantity,2);
  assert.equal(i.cost,6120*SCALE);
  const r=data.rows[0],copy={...r,id:'other',warehouse:'Otro',invoiceId:JSON.stringify(['Otro',r.number])};
  assert.equal(buildInvoices([r,copy]).length,2);
  assert.throws(()=>buildInvoices([r,{...r,timestamp:'2026-11-09 00:00:00'}]));
});
test('discounts are applied once and costs are extended by quantity',()=>{
  const i=a.invoices.find(i=>i.number==='CQP3192');
  assert.equal(i.gross,3003*SCALE);
  assert.equal(i.discount,34997*SCALE);
  assert.equal(i.cost,(6046+1916+1844+8146)*SCALE);
  assert.equal(i.internal,true);
  for(const r of data.rows){
    assert.ok(Math.abs(r.net+r.tax-r.gross)<=2);
    assert.ok(Math.abs(r.unitNet*r.quantity-r.net)<=2);
    assert.equal(r.cost,Math.round(r.unitCost*r.quantity));
  }
});
test('payment combinations are exclusive groups, not duplicated allocations',()=>{
  assert.equal(a.mixed.length,11);
  assert.equal(sum(a.payments,'gross'),a.totals.gross);
  assert.equal(a.payments.reduce((n,p)=>n+p.invoiceCount,0),497);
  for(const i of a.mixed)assert.ok(i.payment.includes(' + '));
  const external=analyzeTransactions(data,{...filters,scope:'external'});
  const internal=analyzeTransactions(data,{...filters,scope:'internal'});
  assert.equal(external.totals.gross+internal.totals.gross,a.totals.gross);
  assert.equal(external.invoices.length+internal.invoices.length,497);
});
test('hour and date filters preserve full baskets and aggregate correctly',()=>{
  assert.equal(a.days.length,22);
  assert.equal(a.daily[0].day,'2026-11-09');
  assert.equal(sum(a.daily,'gross'),a.totals.gross);
  assert.equal(sum(a.hourly,'gross'),a.totals.gross);
  assert.equal(sum(a.categories,'net'),a.totals.net);
  const filtered=analyzeTransactions(data,{...filters,from:'2026-11-27',to:'2026-11-27',hour:'22'});
  assert.ok(filtered.rows.every(r=>r.day==='2026-11-27'&&r.hour==='22'));
  const empty=analyzeTransactions(data,{...filters,from:'2026-11-15',to:'2026-11-15'});
  assert.equal(empty.invoices.length,0);
  assert.equal(empty.totals.margin,null);
  assert.equal(empty.average,0);
  assert.deepEqual(datesBetween('2026-11-30','2026-12-01'),['2026-11-30','2026-12-01']);
});
test('pair counts use invoice presence, not repeated lines or quantity',()=>{
  for(const p of a.baskets){
    const expected=a.invoices.filter(i=>p.codes.every(c=>i.lines.some(r=>r.code===c)));
    assert.equal(p.count,expected.length);
    assert.equal(new Set(p.invoiceIds).size,p.count);
    assert.equal(p.support,p.count/a.invoices.length);
    assert.ok(p.aToB<=1&&p.bToA<=1);
  }
});
test('rejects malformed imports and handles sub-cent money',()=>{
  assert.equal(amount('6999.9984'),6999998400);
  assert.equal(amount('-0.0000006'),-1);
  assert.throws(()=>amount(''));
  assert.throws(()=>amount('Infinity'));
  assert.throws(()=>importTransactions(source.slice(0,-1)));
  const modified=structuredClone(source);
  modified[1].cells.find(c=>c.cell==='T2').value='0';
  assert.throws(()=>importTransactions(modified));
});
