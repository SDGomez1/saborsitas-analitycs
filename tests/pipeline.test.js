import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ExcelJS from 'exceljs';
import {parseWorkbook,fingerprintInvoice} from '../lib/pipeline.mjs';
import {buildFacts,summarizeAnalytics,scaledDecimal} from '../lib/analytics.mjs';

const original=await readFile(new URL('../data/transacciones-source.xlsx',import.meta.url));
const parsed=await parseWorkbook(original,'transacciones.xlsx');
const facts=buildFacts(parsed.invoices);
const filters={from:parsed.from,to:parsed.to};
const analysis=summarizeAnalytics(parsed.invoices,facts,filters);

async function changedWorkbook(change){
  const workbook=new ExcelJS.Workbook();
  await workbook.xlsx.load(original);
  change(workbook.getWorksheet('Transacciones'));
  return workbook.xlsx.writeBuffer();
}

async function singleInvoice({net='100.000001',tax='0',cost='10',quantity=1,returned=0,footerReturns='0',tips='0'}={}){
  const source=new ExcelJS.Workbook();
  await source.xlsx.load(original);
  const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet('Transacciones');
  sheet.addRow(source.getWorksheet('Transacciones').getRow(1).values);
  sheet.addRow(source.getWorksheet('Transacciones').getRow(2).values);
  sheet.getCell('I2').value=quantity;
  sheet.getCell('J2').value=returned;
  for(const col of ['L','P','S','T'])sheet.getCell(col+'2').value=net;
  sheet.getCell('M2').value=cost;
  sheet.getCell('Q2').value=tax;
  sheet.getCell('V4').value='Devoluciones:';
  sheet.getCell('W4').value=footerReturns;
  sheet.getCell('Y4').value=net;
  sheet.getCell('AA4').value=net;
  sheet.getCell('AC4').value=tips;
  return workbook.xlsx.writeBuffer();
}

test('direct XLSX import preserves sample invoices, repeated lines and exact footer',()=>{
  assert.equal(parsed.invoices.length,497);
  assert.equal(parsed.invoices.reduce((sum,invoice)=>sum+invoice.lineCount,0),978);
  assert.equal(analysis.totals.quantity,1114);
  assert.equal(analysis.products.length,43);
  assert.equal(analysis.totals.cost,'5911066000000');
  assert.equal(analysis.totals.gross,parsed.footer.gross);
  assert.equal(parsed.from,'2026-11-09');
  assert.equal(parsed.to,'2026-11-30');
  assert.equal(parsed.source,'transacciones.xlsx');
  const repeated=parsed.invoices.find(invoice=>invoice.lineCount>invoice.skuCount);
  assert.ok(repeated);
  assert.equal(repeated.lineCount,repeated.lines.length);
});

test('invoice fingerprints ignore source row order but preserve repeated line multiplicity',()=>{
  const originalInvoice=parsed.invoices.find(invoice=>invoice.lines.length>1);
  const reordered={...originalInvoice,lines:originalInvoice.lines.toReversed().map(line=>({...line,sourceRow:line.sourceRow+100}))};
  assert.equal(fingerprintInvoice(originalInvoice),fingerprintInvoice(reordered));
  assert.notEqual(fingerprintInvoice(originalInvoice),fingerprintInvoice({...originalInvoice,lines:[...originalInvoice.lines,originalInvoice.lines[0]]}));
});

test('money remains exact above JavaScript integer precision and fractional cost is extended once',async()=>{
  const source=await singleInvoice({net:'9007199254.740993',cost:'100.000003',quantity:0.25});
  const result=await parseWorkbook(source,'large.xlsx');
  const invoice=result.invoices[0];
  assert.equal(invoice.gross,'9007199254740993');
  assert.equal(invoice.cost,'25000001');
  const summary=summarizeAnalytics(result.invoices,buildFacts(result.invoices),{from:result.from,to:result.to});
  assert.equal(summary.totals.gross,'9007199254740993');
  assert.equal(summary.median,'9007199254740993');
  assert.equal(scaledDecimal(1e-7),0n);
  assert.equal(scaledDecimal('0.0000005'),1n);
});

test('aggregate filters preserve invoice boundaries, payment combinations and pair denominators',()=>{
  const warehouse=parsed.invoices[0].warehouse;
  const selected=parsed.invoices.filter(invoice=>invoice.day==='2026-11-26'&&invoice.hour==='13'&&invoice.warehouse===warehouse);
  const summary=summarizeAnalytics(parsed.invoices,facts,{from:'2026-11-26',to:'2026-11-26',hour:'13',warehouse});
  assert.equal(summary.count,selected.length);
  assert.equal(summary.totals.gross,selected.reduce((sum,invoice)=>sum+BigInt(invoice.gross),0n).toString());
  assert.equal(analysis.payments.reduce((sum,payment)=>sum+payment.invoiceCount,0),497);
  const pair=analysis.baskets[0];
  const matching=parsed.invoices.filter(invoice=>pair.codes.every(code=>invoice.lines.some(line=>line.code===code)));
  assert.equal(pair.count,matching.length);
  assert.equal(pair.support,pair.count/497);
  assert.equal(pair.aToB,pair.count/analysis.products.find(product=>product.code===pair.codes[0]).invoiceCount);
  assert.equal(analysis.products.find(product=>product.code===pair.codes[0]).invoiceCount,parsed.invoices.filter(invoice=>invoice.lines.some(line=>line.code===pair.codes[0])).length);
});

test('medians use invoice totals and retain an exact half-micro numerator',()=>{
  const first={...parsed.invoices[0],gross:'100000001',net:'100000001',tax:'0',cost:'0',discount:'0',profit:'100000001'};
  const second={...first,key:'second',gross:'200000002',net:'200000002',profit:'200000002'};
  const summary=summarizeAnalytics([first,second],buildFacts([first,second]),filters);
  assert.equal(summary.medianNumerator,'300000003');
  assert.equal(summary.medianDenominator,2);
  assert.equal(summary.median,'150000002');
});

test('report-level returns and tips stay unallocated and no historical detail is required for summaries',async()=>{
  const result=await parseWorkbook(await singleInvoice({returned:1,footerReturns:'25',tips:'7'}),'returns.xlsx');
  assert.equal(result.footer.returns,'25000000');
  assert.equal(result.footer.tips,'7000000');
  const summaries=result.invoices.map(({lines,...summary})=>summary);
  const summary=summarizeAnalytics(summaries,buildFacts(result.invoices),{from:result.from,to:result.to});
  assert.equal(summary.totals.returned,1);
  assert.equal(summary.totals.gross,'100000001');
  assert.equal(summary.count,1);
});

test('empty filters are explicit and unpublished/inconsistent revisions are rejected',()=>{
  const empty=summarizeAnalytics(parsed.invoices,facts,{from:'2026-11-01',to:'2026-11-02'});
  assert.equal(empty.count,0);
  assert.equal(empty.totals.gross,'0');
  assert.equal(empty.daily.length,2);
  assert.equal(empty.activeDays,0);
  assert.throws(()=>summarizeAnalytics([],facts,filters),/no coincide/);
  assert.throws(()=>summarizeAnalytics(parsed.invoices,facts,{from:'2026-11-31',to:'2026-12-01'}));
});

test('invalid XLSX, schema changes, invalid timestamps, missing invoice numbers and bad totals fail closed',async()=>{
  await assert.rejects(parseWorkbook(Buffer.from('not xlsx'),'data.xlsx'),/XLSX/);
  await assert.rejects(parseWorkbook(original,'data.csv'),/xlsx/);
  for(const change of [
    sheet=>{sheet.getCell('M1').value='Other cost';},
    sheet=>{sheet.getCell('K2').value='2026-11-31 10:00:00';},
    sheet=>{sheet.getCell('F2').value='';},
    sheet=>{sheet.getCell('Y981').value=1;},
    sheet=>{sheet.getCell('S2').value={formula:'1+2'};},
    sheet=>{sheet.getCell('I2').value=0.1234567;},
    sheet=>{sheet.getCell('T2').value=123;}
  ])await assert.rejects(parseWorkbook(await changedWorkbook(change),'invalid.xlsx'));
});
