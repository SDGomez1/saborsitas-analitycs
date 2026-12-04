import ExcelJS from 'exceljs';
import {inflateRawSync} from 'node:zlib';
import {MONEY_KEYS,scaledDecimal,divideRounded} from './analytics.mjs';

const HEADERS={A:'Almacén',F:'# Factura',G:'Código Producto',H:'Detalle Producto',I:'Cantidad',J:'Cant. Devueltas',K:'Fecha',L:'Precio Venta',M:'Precio Compra',N:'Descuento',O:'Desc. Total',P:'Venta - Desc',Q:'Impuesto Total',R:'Impuesto %',S:'Subtotal',T:'Total Venta',V:'Forma Pago',Y:'Usuario',AC:'Categoría',AD:'Proveedor'};

function validateArchive(buffer){
  if(buffer.byteLength>20*1024*1024||buffer.byteLength<22)throw Error('El archivo debe ser un XLSX de hasta 20 MB');
  let end=-1;
  for(let i=buffer.length-22;i>=Math.max(0,buffer.length-65557);i--)if(buffer.readUInt32LE(i)===0x06054b50){end=i;break;}
  if(end<0)throw Error('Archivo XLSX inválido');
  const entries=buffer.readUInt16LE(end+10),size=buffer.readUInt32LE(end+12),start=buffer.readUInt32LE(end+16);
  if(entries>5000||start+size>end||entries===65535||buffer.readUInt16LE(end+4)!==0||buffer.readUInt16LE(end+6)!==0)throw Error('Archivo XLSX demasiado complejo');
  let offset=start,inflated=0;
  const names=new Set();
  for(let n=0;n<entries;n++){
    if(offset+46>buffer.length||buffer.readUInt32LE(offset)!==0x02014b50)throw Error('Archivo XLSX inválido');
    if(buffer.readUInt16LE(offset+8)&1)throw Error('Los archivos cifrados no están soportados');
    const expected=buffer.readUInt32LE(offset+24),compressed=buffer.readUInt32LE(offset+20),method=buffer.readUInt16LE(offset+10),local=buffer.readUInt32LE(offset+42),nameLength=buffer.readUInt16LE(offset+28);
    if(expected===0xffffffff||compressed===0xffffffff||local+30>start||buffer.readUInt32LE(local)!==0x04034b50||![0,8].includes(method)||buffer.readUInt16LE(local+8)!==method||(buffer.readUInt16LE(local+6)&1))throw Error('Archivo XLSX inválido');
    const name=buffer.subarray(offset+46,offset+46+nameLength).toString('utf8');
    const localNameLength=buffer.readUInt16LE(local+26);
    if(names.has(name)||name!==buffer.subarray(local+30,local+30+localNameLength).toString('utf8'))throw Error('Entradas ZIP inválidas');
    names.add(name);
    const contentStart=local+30+localNameLength+buffer.readUInt16LE(local+28);
    if(contentStart+compressed>start||expected>100*1024*1024-inflated)throw Error('El contenido descomprimido excede 100 MB');
    const content=buffer.subarray(contentStart,contentStart+compressed);
    let actual;
    try{actual=method===0?content.byteLength:inflateRawSync(content,{maxOutputLength:Math.max(1,Math.min(expected,100*1024*1024-inflated)+1)}).byteLength;}catch{throw Error('El contenido descomprimido no coincide con el archivo XLSX');}
    if(actual!==expected)throw Error('El contenido descomprimido no coincide con el archivo XLSX');
    inflated+=actual;
    if(inflated>100*1024*1024)throw Error('El contenido descomprimido excede 100 MB');
    offset+=46+buffer.readUInt16LE(offset+28)+buffer.readUInt16LE(offset+30)+buffer.readUInt16LE(offset+32);
  }
  if(offset!==start+size)throw Error('Archivo XLSX inválido');
}

function value(cell){
  const current=cell.value;
  if(current===null||current===undefined)return '';
  if(current instanceof Date)return current.toISOString().slice(0,19).replace('T',' ');
  if(typeof current==='string'||typeof current==='number')return current;
  if(typeof current==='object'&&'result' in current&&current.result!==undefined){
    if(typeof current.result==='string'||typeof current.result==='number')return current.result;
  }
  if(current.richText)return current.richText.map(part=>part.text).join('');
  throw Error(`Valor de celda no soportado: ${cell.address}`);
}

function text(row,col){return String(value(row.getCell(col))).trim();}
function money(row,col){
  try{
    const raw=value(row.getCell(col)),scaled=scaledDecimal(raw);
    if(typeof raw==='number'&&(scaled>BigInt(Number.MAX_SAFE_INTEGER)||scaled<-BigInt(Number.MAX_SAFE_INTEGER)))throw Error('Usa una celda de texto para conservar este importe');
    return scaled.toString();
  }catch{throw Error(`Importe inválido o fuera de precisión de Excel en ${col}${row.number}`);}
}
function quantity(row,col){
  const raw=value(row.getCell(col)),parsed=Number(raw),scaled=scaledDecimal(raw);
  if(!Number.isFinite(parsed)||String(raw).trim()===''||scaled>BigInt(Number.MAX_SAFE_INTEGER)||scaled<0n||Number(scaled)/1000000!==parsed)throw Error(`Cantidad inválida en ${col}${row.number}`);
  return parsed;
}
function total(lines,key){return lines.reduce((sum,line)=>sum+BigInt(line[key]),0n).toString();}
function totalQuantity(lines,key){const sum=lines.reduce((n,line)=>n+scaledDecimal(line[key]),0n);if(sum>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Cantidad fuera de precisión segura');return Number(sum)/1000000;}

export function fingerprintInvoice(invoice){
  const identity={number:invoice.number,warehouse:invoice.warehouse,timestamp:invoice.timestamp,payment:invoice.payment,internal:invoice.internal,mixed:invoice.mixed,user:invoice.user,quantity:invoice.quantity,returned:invoice.returned,...Object.fromEntries(MONEY_KEYS.map(key=>[key,invoice[key]])),lines:invoice.lines.map(({sourceRow,...line})=>JSON.stringify(Object.fromEntries(Object.entries(line).sort(([a],[b])=>a.localeCompare(b))))).sort()};
  return JSON.stringify(identity);
}

export async function parseWorkbook(input,filename,{allowEmpty=false}={}){
  if(typeof filename!=='string'||!filename.toLowerCase().endsWith('.xlsx')||filename.length>255)throw Error('Selecciona un archivo .xlsx');
  const buffer=Buffer.from(input);
  validateArchive(buffer);
  const workbook=new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet=workbook.getWorksheet('Transacciones');
  if(!sheet)throw Error('Falta la hoja Transacciones');
  if(sheet.rowCount>50005||sheet.columnCount>100)throw Error('El reporte excede los límites de importación');
  const header=sheet.getRow(1);
  for(const [col,title] of Object.entries(HEADERS))if(text(header,col)!==title)throw Error(`Columna inesperada: ${col} (${title})`);
  const invoices=new Map();
  let footer=null,lineCount=0;
  for(let n=2;n<=sheet.rowCount;n++){
    const row=sheet.getRow(n);
    if(text(row,'V')==='Devoluciones:'){
      if(footer)throw Error('El reporte contiene varios pies de totales');
      footer={gross:money(row,'Y'),returns:money(row,'W'),total:money(row,'AA'),tips:money(row,'AC')};
      continue;
    }
    const number=text(row,'F');
    if(!number){if(['A','G','H','I','K','S','T'].some(col=>text(row,col)!==''))throw Error(`Falta la factura en fila ${n}`);continue;}
    if(footer)throw Error('Hay ventas después del pie del reporte');
    const warehouse=text(row,'A'),code=text(row,'G'),product=text(row,'H'),timestamp=text(row,'K');
    if(!warehouse||!code||!product||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(timestamp)||!Number.isFinite(Date.parse(timestamp.replace(' ','T')+'Z'))||new Date(timestamp.replace(' ','T')+'Z').toISOString().slice(0,19)!==timestamp.replace(' ','T'))throw Error(`Fila inválida: ${n}`);
    const units=quantity(row,'I'),returned=quantity(row,'J');
    if(units<=0||returned>units)throw Error(`Cantidad inválida en fila ${n}`);
    const unitPrice=money(row,'L'),unitCost=money(row,'M'),discount=money(row,'O'),net=money(row,'S'),tax=money(row,'Q'),gross=money(row,'T');
    const discrepancy=BigInt(gross)-BigInt(net)-BigInt(tax);
    if(discrepancy>2n||discrepancy<-2n)throw Error(`Venta e impuesto no concuerdan en fila ${n}`);
    const methods=[...new Set((text(row,'V')||'Sin informar').split(',').map(part=>part.trim()).filter(Boolean))].sort();
    const payment=methods.join(' + '),key=JSON.stringify([warehouse,number]);
    const cost=divideRounded(BigInt(unitCost)*scaledDecimal(units),1000000n).toString();
    const line={sourceRow:n,code,product,category:text(row,'AC')||'Sin categoría',supplier:text(row,'AD')||'Sin proveedor',quantity:units,returned,unitPrice,unitCost,discount,net,tax,gross,cost,profit:(BigInt(net)-BigInt(cost)).toString()};
    if(!invoices.has(key))invoices.set(key,{key,number,warehouse,timestamp,day:timestamp.slice(0,10),hour:timestamp.slice(11,13),payment,mixed:methods.length>1,internal:methods.some(method=>method.toLowerCase()==='consumo_emplead'),user:text(row,'Y')||'Sin usuario',lines:[]});
    const invoice=invoices.get(key);
    if(invoice.timestamp!==timestamp||invoice.payment!==payment||invoice.user!==(text(row,'Y')||'Sin usuario'))throw Error(`Datos inconsistentes en factura ${number}`);
    invoice.lines.push(line);
    lineCount++;
    if(lineCount>50000)throw Error('El reporte excede 50000 líneas');
  }
  if(!footer||(!lineCount&&(!allowEmpty||Object.values(footer).some(amount=>BigInt(amount)!==0n))))throw Error('El reporte está vacío o no tiene totales');
  const result=[...invoices.values()].map(invoice=>({...invoice,...Object.fromEntries(MONEY_KEYS.map(key=>[key,total(invoice.lines,key)])),quantity:totalQuantity(invoice.lines,'quantity'),returned:totalQuantity(invoice.lines,'returned'),lineCount:invoice.lines.length,skuCount:new Set(invoice.lines.map(line=>line.code)).size}));
  const difference=BigInt(total(result,'gross'))-BigInt(footer.gross);
  if(difference>BigInt(lineCount)||difference<-BigInt(lineCount))throw Error('El total de líneas no concuerda con el reporte');
  const days=result.map(invoice=>invoice.day).sort();
  return {source:filename,from:days[0],to:days.at(-1),footer,invoices:result};
}
