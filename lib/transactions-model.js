export const SCALE=1000000;
export function amount(value){
  const text=String(value);
  if(!/^-?\d+(\.\d+)?$/.test(text))throw Error(`Importe inválido: ${text}`);
  const [whole,fraction='']=text.replace('-','').split('.');
  let result=BigInt(whole)*1000000n+BigInt(fraction.slice(0,6).padEnd(6,'0'));
  if(Number(fraction[6]??0)>=5)result++;
  if(text.startsWith('-'))result=-result;
  const n=Number(result);
  if(!Number.isSafeInteger(n))throw Error('Importe fuera de precisión segura');
  return n;
}
export const sum=(rows,key)=>{const n=rows.reduce((s,r)=>s+r[key],0);if(!Number.isFinite(n))throw Error('Total inválido');return n};
export const ratio=(n,d)=>d?n/d:0;
export function datesBetween(from,to){
  const dates=[];
  for(let t=Date.parse(from+'T00:00:00Z');t<=Date.parse(to+'T00:00:00Z');t+=86400000)dates.push(new Date(t).toISOString().slice(0,10));
  return dates;
}
export function importTransactions(source){
  const sheet=source.map(r=>({sourceRow:r.row,...Object.fromEntries(r.cells.map(c=>[c.cell.replace(/\d+/,''),c.value]))}));
  for(const [col,title] of Object.entries({A:'Almacén',F:'# Factura',G:'Código Producto',H:'Detalle Producto',I:'Cantidad',K:'Fecha',M:'Precio Compra',S:'Subtotal',T:'Total Venta'}))if(sheet[0][col]!==title)throw Error(`Columna inesperada: ${col}`);
  const rows=sheet.filter(r=>r.F?.trim()).slice(1).map(r=>{
    if(!r.A?.trim()||!r.G?.trim()||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(r.K))throw Error(`Fila inválida ${r.sourceRow}`);
    const quantity=Number(r.I),returned=Number(r.J);
    if(!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(returned)||returned<0)throw Error(`Cantidad inválida ${r.sourceRow}`);
    const methods=[...new Set((r.V||'Sin informar').split(',').map(v=>v.trim()).filter(Boolean))].sort();
    const invoiceId=JSON.stringify([r.A.trim(),r.F.trim()]);
    return {id:`row-${r.sourceRow}`,sourceRow:r.sourceRow,invoiceId,number:r.F.trim(),warehouse:r.A.trim(),code:r.G.trim(),product:r.H.trim(),quantity,returned,timestamp:r.K,day:r.K.slice(0,10),hour:r.K.slice(11,13),unitPrice:amount(r.L),unitCost:amount(r.M),unitDiscount:amount(r.N),discount:amount(r.O),unitNet:amount(r.P),tax:amount(r.Q),taxRate:Number(r.R),net:amount(r.S),gross:amount(r.T),cost:Math.round(amount(r.M)*quantity),methods,payment:methods.join(' + '),mixed:methods.length>1,internal:methods.some(m=>m.toLowerCase()==='consumo_emplead'),category:r.AC?.trim()||'Sin categoría',supplier:r.AD?.trim()||'Sin proveedor',user:r.Y?.trim()||'Sin usuario',seller:r.W?.trim()||'',promotion:r.AA?.trim()||'',note:r.AB?.trim()||'',customer:r.B?.trim()||'Sin cliente'};
  });
  if(!rows.length||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Reporte vacío o filas duplicadas');
  const footer=sheet.find(r=>r.V==='Devoluciones:');
  if(!footer)throw Error('Faltan los totales del reporte');
  const days=rows.map(r=>r.day).sort();
  const dataset={source:'transacciones_551dbbba-4555-4953-9416-15c146b8bfe0.xlsx',from:days[0],to:days.at(-1),rows,footer:{gross:amount(footer.Y),returns:amount(footer.W),total:amount(footer.AA),tips:amount(footer.AC)}};
  if(Math.abs(sum(rows,'gross')-dataset.footer.gross)>rows.length)throw Error('El total de líneas no concuerda con el reporte');
  buildInvoices(rows);
  return dataset;
}
export function buildInvoices(rows){
  const groups=new Map();
  for(const r of rows){if(!groups.has(r.invoiceId))groups.set(r.invoiceId,[]);groups.get(r.invoiceId).push(r)}
  return [...groups].map(([id,lines])=>{
    const first=lines[0];
    if(lines.some(r=>r.timestamp!==first.timestamp||r.payment!==first.payment))throw Error(`Datos inconsistentes en factura ${first.number}`);
    return {id,number:first.number,day:first.day,hour:first.hour,timestamp:first.timestamp,warehouse:first.warehouse,payment:first.payment,mixed:first.mixed,internal:first.internal,user:first.user,lines,...Object.fromEntries(['quantity','returned','net','tax','gross','cost','discount'].map(k=>[k,sum(lines,k)])),profit:sum(lines,'net')-sum(lines,'cost')};
  });
}
export function summarize(rows){
  const result=Object.fromEntries(['quantity','returned','net','tax','gross','cost','discount'].map(k=>[k,sum(rows,k)]));
  result.profit=result.net-result.cost;
  result.margin=result.net>0?result.profit/result.net:null;
  return result;
}
export function analyzeTransactions(dataset,filters){
  const rows=dataset.rows.filter(r=>r.day>=filters.from&&r.day<=filters.to&&(!filters.hour||r.hour===filters.hour)&&(!filters.warehouse||r.warehouse===filters.warehouse)&&(!filters.payment||r.payment===filters.payment)&&(filters.scope==='all'||(filters.scope==='internal'?r.internal:!r.internal)));
  const invoices=buildInvoices(rows),totals=summarize(rows),days=datesBetween(filters.from,filters.to);
  function groupBy(key){
    const groups=new Map();
    for(const r of rows){if(!groups.has(r[key]))groups.set(r[key],[]);groups.get(r[key]).push(r)}
    return [...groups].map(([name,lines])=>({name,...summarize(lines),invoiceCount:new Set(lines.map(r=>r.invoiceId)).size,days:new Set(lines.map(r=>r.day)).size,lines}));
  }
  const products=groupBy('code').map(p=>({...p,code:p.name,name:p.lines[0].product})).sort((a,b)=>b.net-a.net||a.code.localeCompare(b.code));
  let cumulative=0;
  for(const p of products){p.segment=totals.net>0?(cumulative/totals.net<0.8?'A':cumulative/totals.net<0.95?'B':'C'):'—';cumulative+=p.net;p.share=ratio(p.net,totals.net);p.cumulative=ratio(cumulative,totals.net)}
  const daily=days.map(day=>{const list=rows.filter(r=>r.day===day);return {day,...summarize(list),count:invoices.filter(i=>i.day===day).length}});
  const hourly=Array.from({length:24},(_,n)=>{const hour=String(n).padStart(2,'0');const list=rows.filter(r=>r.hour===hour);const count=invoices.filter(i=>i.hour===hour).length;return {hour,...summarize(list),count,ticket:ratio(sum(list,'gross'),count)}});
  const weekdays=[1,2,3,4,5,6,0].map(index=>{const list=daily.filter(d=>new Date(d.day+'T12:00:00Z').getUTCDay()===index);return {label:['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'][index],days:list.length,active:list.filter(d=>d.count>0).length,average:ratio(sum(list,'gross'),list.length),count:sum(list,'count')}});
  const pairs=new Map(),occurrences=new Map();
  for(const invoice of invoices){
    const codes=[...new Set(invoice.lines.map(r=>r.code))].sort();
    for(const code of codes)occurrences.set(code,(occurrences.get(code)||0)+1);
    for(let a=0;a<codes.length;a++)for(let b=a+1;b<codes.length;b++){
      const key=JSON.stringify([codes[a],codes[b]]);
      const pair=pairs.get(key)||{key,codes:[codes[a],codes[b]],names:[codes[a],codes[b]].map(c=>invoice.lines.find(r=>r.code===c).product),invoiceIds:[]};
      pair.invoiceIds.push(invoice.id);pairs.set(key,pair);
    }
  }
  const baskets=[...pairs.values()].map(p=>({...p,count:p.invoiceIds.length,support:ratio(p.invoiceIds.length,invoices.length),aToB:ratio(p.invoiceIds.length,occurrences.get(p.codes[0])),bToA:ratio(p.invoiceIds.length,occurrences.get(p.codes[1]))})).sort((a,b)=>b.count-a.count);
  const amounts=invoices.map(i=>i.gross).sort((a,b)=>a-b);
  const median=amounts.length?(amounts[Math.floor((amounts.length-1)/2)]+amounts[Math.floor(amounts.length/2)])/2:0;
  return {rows,invoices,totals,days,daily,hourly,weekdays,products,categories:groupBy('category').sort((a,b)=>b.net-a.net),suppliers:groupBy('supplier').sort((a,b)=>b.net-a.net),payments:groupBy('payment').sort((a,b)=>b.gross-a.gross),baskets,average:ratio(totals.gross,invoices.length),median,unitsPerInvoice:ratio(totals.quantity,invoices.length),activeDays:daily.filter(d=>d.count>0).length,discounted:invoices.filter(i=>i.discount>0),losses:invoices.filter(i=>i.profit<0),mixed:invoices.filter(i=>i.mixed),internal:invoices.filter(i=>i.internal)};
}
