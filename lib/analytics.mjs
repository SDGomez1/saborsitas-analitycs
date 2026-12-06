export const MONEY_KEYS=['net','tax','gross','cost','discount','profit'];
const QUANTITY_SCALE=1000000n;

export function scaledDecimal(value,places=6){
  let text=String(value).trim();
  if(typeof value==='number'&&!Number.isFinite(value))throw Error('Valor numérico no finito');
  if(typeof value==='number'&&/[eE]/.test(text)){
    const [coefficient,exponent]=text.toLowerCase().split('e');
    const negative=coefficient.startsWith('-');
    const [whole,fraction='']=coefficient.replace('-','').split('.');
    const digits=whole+fraction,position=whole.length+Number(exponent);
    text=(negative?'-':'')+(position<=0?'0.'+'0'.repeat(-position)+digits:position>=digits.length?digits+'0'.repeat(position-digits.length):digits.slice(0,position)+'.'+digits.slice(position));
  }
  if(!/^-?\d+(\.\d+)?$/.test(text)||text.length>60)throw Error('Formato decimal inválido');
  const negative=text.startsWith('-');
  const [whole,fraction='']=text.replace('-','').split('.');
  let result=BigInt(whole)*10n**BigInt(places)+BigInt(fraction.slice(0,places).padEnd(places,'0')||'0');
  if(Number(fraction[places]??0)>=5)result++;
  return negative?-result:result;
}

export function divideRounded(value,divisor){
  if(divisor<=0n)throw Error('Divisor inválido');
  const negative=value<0n,absolute=negative?-value:value;
  const quotient=(absolute+divisor/2n)/divisor;
  return negative?-quotient:quotient;
}

function quantityNumber(value){
  if(value>BigInt(Number.MAX_SAFE_INTEGER)||value<-BigInt(Number.MAX_SAFE_INTEGER))throw Error('Cantidad fuera de precisión segura');
  return Number(value)/Number(QUANTITY_SCALE);
}

function totals(rows){
  const result=Object.fromEntries(MONEY_KEYS.map(key=>[key,rows.reduce((s,r)=>s+BigInt(r[key]??'0'),0n).toString()]));
  result.quantity=quantityNumber(rows.reduce((s,r)=>s+scaledDecimal(r.quantity??0),0n));
  result.returned=quantityNumber(rows.reduce((s,r)=>s+scaledDecimal(r.returned??0),0n));
  result.invoiceCount=rows.reduce((s,r)=>s+(r.invoiceCount??1),0);
  result.profit=(BigInt(result.net)-BigInt(result.cost)).toString();
  result.margin=BigInt(result.net)>0n?fraction(result.profit,result.net):null;
  return result;
}

function fraction(numerator,denominator){
  if(BigInt(denominator)===0n)return null;
  return Number(BigInt(numerator)*100000000n/BigInt(denominator))/100000000;
}

function dimensions(invoice){
  return {day:invoice.day,hour:invoice.hour,warehouse:invoice.warehouse,payment:invoice.payment,internal:invoice.internal,mixed:invoice.mixed};
}

export function buildFacts(invoices){
  const groups=new Map();
  const add=(invoice,kind,key,label,rows,extra={})=>{
    const dims=dimensions(invoice),id=JSON.stringify([kind,key,...Object.values(dims)]);
    const value=totals(rows);
    if(!groups.has(id)){
      if(groups.size>=100000)throw Error('El reporte excede 100000 grupos analíticos; importa períodos más cortos');
      groups.set(id,{kind,key,label,...dims,...extra,quantity:0,returned:0,...Object.fromEntries(MONEY_KEYS.map(k=>[k,'0'])),invoiceCount:0});
    }
    const group=groups.get(id);
    for(const k of MONEY_KEYS)group[k]=(BigInt(group[k])+BigInt(value[k])).toString();
    group.quantity=quantityNumber(scaledDecimal(group.quantity)+scaledDecimal(value.quantity));
    group.returned=quantityNumber(scaledDecimal(group.returned)+scaledDecimal(value.returned));
    group.invoiceCount++;
  };
  for(const invoice of invoices){
    add(invoice,'sales','sales','Ventas',[invoice]);
    for(const [kind,field] of [['product','code'],['category','category'],['supplier','supplier']]){
      const entries=new Map();
      for(const line of invoice.lines){const key=line[field];if(!entries.has(key))entries.set(key,[]);entries.get(key).push(line);}
      for(const [key,lines] of entries)add(invoice,kind,key,kind==='product'?lines[0].product:key,lines);
    }
    const codes=[...new Set(invoice.lines.map(line=>line.code))].sort();
    for(let a=0;a<codes.length;a++)for(let b=a+1;b<codes.length;b++){
      const pair=[codes[a],codes[b]],labels=pair.map(code=>invoice.lines.find(line=>line.code===code).product);
      add(invoice,'pair',JSON.stringify(pair),labels.join(' + '),[],{codes:pair,labels});
    }
  }
  return [...groups.values()];
}

function validateDate(value){
  return /^\d{4}-\d{2}-\d{2}$/.test(value??'')&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
}

function select(row,filters){
  return row.day>=filters.from&&row.day<=filters.to&&(!filters.hour||row.hour===filters.hour)&&(!filters.warehouse||row.warehouse===filters.warehouse)&&(!filters.payment||row.payment===filters.payment)&&(filters.scope==='all'||(filters.scope==='internal'?row.internal:!row.internal));
}

function grouped(rows,keyOf){
  const groups=new Map();
  for(const row of rows){const key=keyOf(row);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
  return [...groups].map(([key,list])=>({key,label:list[0].label??key,...totals(list)}));
}

const descendingMoney=(key)=>(a,b)=>BigInt(a[key])===BigInt(b[key])?String(a.key).localeCompare(String(b.key)):BigInt(a[key])>BigInt(b[key])?-1:1;

export function summarizeAnalytics(invoiceSummaries,facts,filters){
  filters={hour:'',warehouse:'',payment:'',scope:'all',...filters};
  if(filters.breakdown&&!['warehouse','payment'].includes(filters.breakdown))throw Error('Desglose inválido');
  if(!validateDate(filters.from)||!validateDate(filters.to)||filters.from>filters.to||!['all','internal','external'].includes(filters.scope)||filters.hour&&!/^(0\d|1\d|2[0-3])$/.test(filters.hour))throw Error('Filtros inválidos');
  const numberOfDays=(Date.parse(filters.to)-Date.parse(filters.from))/86400000+1;
  if(numberOfDays>3660)throw Error('Selecciona un período de hasta diez años');
  const invoices=invoiceSummaries.filter(row=>select(row,filters));
  const selected=facts.filter(row=>select(row,filters));
  const sales=selected.filter(row=>row.kind==='sales');
  const total=totals(sales),count=invoices.length;
  if(total.invoiceCount!==count)throw Error('La revisión de facturas no coincide con los agregados');
  const amounts=invoices.map(i=>BigInt(i.gross)).sort((a,b)=>a===b?0:a<b?-1:1);
  const medianNumerator=count?(amounts[Math.floor((count-1)/2)]+amounts[Math.floor(count/2)]).toString():'0';
  const median=divideRounded(BigInt(medianNumerator),2n).toString();
  const dailyGroups=new Map(grouped(sales,r=>r.day).map(r=>[r.key,r]));
  const daily=Array.from({length:numberOfDays},(_,n)=>{
    const day=new Date(Date.parse(filters.from+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
    return {...(dailyGroups.get(day)??{key:day,label:day,...totals([])}),day,count:dailyGroups.get(day)?.invoiceCount??0};
  });
  const hourGroups=new Map(grouped(sales,r=>r.hour).map(r=>[r.key,r]));
  const hourly=Array.from({length:24},(_,n)=>{const hour=String(n).padStart(2,'0'),value=hourGroups.get(hour)??{key:hour,label:hour,...totals([])};return {...value,hour,count:value.invoiceCount,ticket:value.invoiceCount?divideRounded(BigInt(value.gross),BigInt(value.invoiceCount)).toString():'0'};});
  const products=grouped(selected.filter(r=>r.kind==='product'),r=>r.key).sort(descendingMoney('net')).map(row=>({...row,code:row.key,name:row.label}));
  const productHourly=filters.includeProductHours?Array.from({length:24},(_,n)=>{
    const hour=String(n).padStart(2,'0');
    const rows=selected.filter(row=>row.kind==='product'&&row.hour===hour);
    return {hour,products:grouped(rows,row=>row.key).sort(descendingMoney('net')).map(row=>({...row,code:row.key,name:row.label}))};
  }):undefined;
  let cumulative=0n;
  for(const product of products){product.segment=BigInt(total.net)>0n?(cumulative*100n<BigInt(total.net)*80n?'A':cumulative*100n<BigInt(total.net)*95n?'B':'C'):'—';cumulative+=BigInt(product.net);product.share=fraction(product.net,total.net);product.cumulative=fraction(cumulative,total.net);}
  const productMap=new Map(products.map(product=>[product.code,product]));
  const baskets=grouped(selected.filter(r=>r.kind==='pair'),r=>r.key).map(row=>{
    const codes=JSON.parse(row.key);
    return {key:row.key,codes,names:codes.map(code=>productMap.get(code)?.name??code),count:row.invoiceCount,support:count?row.invoiceCount/count:null,aToB:row.invoiceCount/(productMap.get(codes[0])?.invoiceCount||1),bToA:row.invoiceCount/(productMap.get(codes[1])?.invoiceCount||1)};
  }).sort((a,b)=>b.count-a.count||a.key.localeCompare(b.key));
  const weekdays=[1,2,3,4,5,6,0].map(index=>{const entries=daily.filter(day=>new Date(day.day+'T12:00:00Z').getUTCDay()===index),value=totals(entries);return {index,label:['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'][index],...value,days:entries.length,active:entries.filter(day=>day.count>0).length,average:entries.length?divideRounded(BigInt(value.gross),BigInt(entries.length)).toString():'0'};});
  return {totals:total,count,median,medianNumerator,medianDenominator:2,average:count?divideRounded(BigInt(total.gross),BigInt(count)).toString():'0',daily,hourly,weekdays,products,...(productHourly?{productHourly}:{}),categories:grouped(selected.filter(r=>r.kind==='category'),r=>r.key).sort(descendingMoney('net')),suppliers:grouped(selected.filter(r=>r.kind==='supplier'),r=>r.key).sort(descendingMoney('net')),payments:grouped(sales,r=>r.payment).map(row=>({...row,label:row.key})).sort(descendingMoney('gross')),...(filters.breakdown?{breakdownRows:grouped(sales,r=>r[filters.breakdown]).map(row=>({...row,label:row.key})).sort(descendingMoney('net'))}:{}),baskets,activeDays:daily.filter(day=>day.count>0).length,unitsPerInvoice:count?total.quantity/count:0,discountedCount:invoices.filter(i=>BigInt(i.discount)>0n).length,lossCount:invoices.filter(i=>BigInt(i.profit)<0n).length,mixedCount:invoices.filter(i=>i.mixed).length,internalCount:invoices.filter(i=>i.internal).length};
}
