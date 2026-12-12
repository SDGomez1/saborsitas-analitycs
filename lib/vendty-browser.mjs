import {setTimeout as delay} from 'node:timers/promises';
import {listingPath,receiptPath,readClosures} from './vendty-cash.mjs';

export const POS_ORIGIN='https://pos.vendty.com';
export const MAX_REPORT_BYTES=20*1024*1024;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const READ_PATHS=new Set(['/index.php/auth/login','/index.php/frontend/index','/index.php/informes/transacionesinforme','/index.php/informes/mis_reportes']);
const WRITE_PATHS=new Set(['/index.php/auth/login','/index.php/informes/transacionesinforme_data','/index.php/informes/check_job_status_ajax']);
const STATIC_HOSTS=new Set(['ajax.googleapis.com','maxcdn.bootstrapcdn.com','cdn.jsdelivr.net','fonts.googleapis.com','fonts.gstatic.com']);
const S3_HOST=/^[a-z0-9][a-z0-9.-]*\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/;
const CODES=new Set(['login','captcha','report','download','timeout','uncertain','worker']);

export class VendtyWorkerError extends Error {
  constructor(code){super(`Vendty: ${CODES.has(code)?code:'worker'}`);this.code=CODES.has(code)?code:'worker';}
}

export function safeFailureCode(error){return error instanceof VendtyWorkerError?error.code:'worker';}

export function validateRange(from,to){
  const valid=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(`${value}T00:00:00Z`))&&new Date(`${value}T00:00:00Z`).toISOString().slice(0,10)===value;
  if(!valid(from)||!valid(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>30)throw new VendtyWorkerError('report');
}

export function validateJobUuid(value){if(typeof value!=='string'||!UUID.test(value))throw new VendtyWorkerError('report');return value;}

export function permittedPosRequest(method,value){
  let url;
  try{url=new URL(value,POS_ORIGIN);}catch{return false;}
  if(url.origin!==POS_ORIGIN||url.username||url.password||/%2f|%5c|%2e/i.test(url.pathname))return false;
  if(method==='GET'&&url.pathname===listingPath)return true;
  if(method==='GET'&&url.pathname.startsWith(receiptPath))return !url.search&&/^[1-9]\d{0,15}$/.test(url.pathname.slice(receiptPath.length));
  if(method==='GET')return READ_PATHS.has(url.pathname)||new RegExp(`^/index.php/informes/download_job_result/${UUID.source.slice(1,-1)}$`,'i').test(url.pathname);
  return method==='POST'&&WRITE_PATHS.has(url.pathname)&&!url.search;
}

export function permittedBrowserRequest(method,value,resourceType){
  let url;
  try{url=new URL(value);}catch{return false;}
  if(url.protocol!=='https:'||url.username||url.password)return false;
  if(url.origin===POS_ORIGIN)return permittedPosRequest(method,url.href)||(method==='GET'&&url.pathname.startsWith('/public/')&&resourceType!=='document');
  if(url.origin==='https://apipos.vendty.com')return method==='POST'&&url.pathname==='/api/v1/login';
  if(['www.google.com','www.recaptcha.net','www.gstatic.com'].includes(url.hostname))return ['GET','POST'].includes(method)&&url.pathname.startsWith('/recaptcha/');
  return method==='GET'&&STATIC_HOSTS.has(url.hostname)&&resourceType!=='document';
}

export function parseReportRedirect(location){
  let url;
  try{url=new URL(location,POS_ORIGIN);}catch{throw new VendtyWorkerError('uncertain');}
  const uuid=url.searchParams.get('highlight');
  if(url.origin!==POS_ORIGIN||url.pathname!=='/index.php/informes/mis_reportes'||!uuid||!UUID.test(uuid))throw new VendtyWorkerError('uncertain');
  return uuid;
}

export function permittedDownloadUrl(value,jobUuid){
  let url;
  try{url=new URL(value);}catch{return false;}
  if(url.protocol!=='https:'||url.username||url.password||url.port)return false;
  if(url.origin===POS_ORIGIN)return url.pathname===`/index.php/informes/download_job_result/${validateJobUuid(jobUuid)}`&&!url.search;
  return S3_HOST.test(url.hostname)&&url.pathname.endsWith('.xlsx');
}

export async function readBoundedReport(response){
  if(!response.ok||!response.body)throw new VendtyWorkerError('download');
  const declared=response.headers.get('content-length');
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_REPORT_BYTES)){await response.body.cancel();throw new VendtyWorkerError('download');}
  const parts=[];let length=0;
  const reader=response.body.getReader();
  try{
    while(true){const next=await reader.read();if(next.done)break;length+=next.value.byteLength;if(length>MAX_REPORT_BYTES)throw new VendtyWorkerError('download');parts.push(next.value);}
  }catch(error){await reader.cancel().catch(()=>{});throw error;}
  const result=Buffer.concat(parts,length);
  if(result.length<4||!result.subarray(0,4).equals(Buffer.from([80,75,3,4])))throw new VendtyWorkerError('download');
  return result;
}

async function posRequest(context,method,path,form){
  const url=new URL(path,POS_ORIGIN).href;
  if(!permittedPosRequest(method,url))throw new VendtyWorkerError('report');
  return context.request.fetch(url,{method,form,maxRedirects:0,timeout:30000,failOnStatusCode:false});
}

async function login(context,page,credentials){
  if(typeof credentials?.email!=='string'||typeof credentials?.password!=='string'||!credentials.email||!credentials.password)throw new VendtyWorkerError('login');
  try{
    await page.goto(`${POS_ORIGIN}/index.php/auth/login`,{waitUntil:'domcontentloaded',timeout:30000});
    await page.locator('#identity').fill(credentials.email);
    await page.locator('#password').fill(credentials.password);
    await Promise.all([page.waitForURL(url=>url.origin===POS_ORIGIN&&url.pathname==='/index.php/frontend/index',{timeout:60000,waitUntil:'domcontentloaded'}),page.locator('.button-login').click()]);
    await page.waitForFunction(()=>!!JSON.parse(localStorage.getItem('api_auth')||'{}').user?.db_config_id,{},{timeout:15000});
    const tenantId=await page.evaluate(()=>String(JSON.parse(localStorage.getItem('api_auth')||'{}').user?.db_config_id??''));
    if(!credentials.tenantId||tenantId!==credentials.tenantId)throw new VendtyWorkerError('login');
    const check=await posRequest(context,'GET','/index.php/informes/transacionesinforme');
    const valid=check.ok()&&(await check.text()).includes('transacionesinforme_data');
    await check.dispose();
    if(!valid)throw new VendtyWorkerError('login');
  }catch(error){
    if(error instanceof VendtyWorkerError)throw error;
    const challenged=await page.locator('iframe[src*="recaptcha"][title*="challenge"]').count().catch(()=>0);
    throw new VendtyWorkerError(challenged?'captcha':'login');
  }
}

async function requestExport(context,from,to){
  let response;
  try{
    response=await posRequest(context,'POST','/index.php/informes/transacionesinforme_data',{dateinicial:from,datefinal:to,id_categoria:'0',almacen:'0'});
    if(![301,302,303].includes(response.status()))throw new VendtyWorkerError('uncertain');
    return parseReportRedirect(response.headers().location);
  }catch{throw new VendtyWorkerError('uncertain');}
  finally{await response?.dispose();}
}

async function waitForReport(context,jobUuid,signal){
  const deadline=Date.now()+30*60*1000;
  while(Date.now()<deadline){
    signal?.throwIfAborted();
    const response=await posRequest(context,'POST','/index.php/informes/check_job_status_ajax',{job_uuid:jobUuid});
    let payload;
    try{if(!response.ok())throw new VendtyWorkerError('report');payload=await response.json();}catch{throw new VendtyWorkerError('report');}finally{await response.dispose();}
    const job=payload?.job;
    if(payload?.success!==true||!job||job.uuid!==jobUuid||!['pending','processing','completed','failed'].includes(job.status))throw new VendtyWorkerError('report');
    if(job.status==='failed')throw new VendtyWorkerError('report');
    if(job.status==='completed'){if(job.file_available!==true)throw new VendtyWorkerError('download');return;}
    await delay(30000,undefined,{signal});
  }
  throw new VendtyWorkerError('timeout');
}

async function downloadReport(context,jobUuid,signal){
  let url=`${POS_ORIGIN}/index.php/informes/download_job_result/${jobUuid}`;
  const cookies=await context.cookies(POS_ORIGIN);
  const userAgent=await context.pages()[0].evaluate(()=>navigator.userAgent);
  const cookieHeader=cookies.map(cookie=>`${cookie.name}=${cookie.value}`).join('; ');
  for(let redirects=0;redirects<4;redirects++){
    if(!permittedDownloadUrl(url,jobUuid))throw new VendtyWorkerError('download');
    const headers=new URL(url).origin===POS_ORIGIN?{Cookie:cookieHeader,'User-Agent':userAgent}:{};
    const response=await fetch(url,{redirect:'manual',headers,signal:AbortSignal.any([signal??new AbortController().signal,AbortSignal.timeout(60000)])});
    if([301,302,303,307,308].includes(response.status)){
      const location=response.headers.get('location');await response.body?.cancel();
      if(!location)throw new VendtyWorkerError('download');
      url=new URL(location,url).href;continue;
    }
    return readBoundedReport(response);
  }
  throw new VendtyWorkerError('download');
}

async function syncClosures(context,job,save,signal){
  const deadline=AbortSignal.timeout(120000);
  const rows=await readClosures(async path=>{
    signal?.throwIfAborted();
    deadline.throwIfAborted();
    const response=await posRequest(context,'GET',path);
    try{
      if(!response.ok())throw new VendtyWorkerError('report');
      const body=await response.body();
      if(body.length>1024*1024)throw new VendtyWorkerError('report');
      return body.toString('utf8');
    }finally{await response.dispose();}
  },job.from,job.to);
  if(rows.length)await save(rows);
}

export async function exportVendtyReport(job,{checkpoint,signal,saveClosures,onClosureError}){
  validateRange(job.from,job.to);
  if(job.jobUuid)validateJobUuid(job.jobUuid);
  if(job.phase==='requesting'&&!job.jobUuid)throw new VendtyWorkerError('uncertain');
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})});
  const abort=()=>{void browser.close().catch(()=>{});};
  signal?.addEventListener('abort',abort,{once:true});
  try{
    signal?.throwIfAborted();
    const context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block'});
    await context.route('**/*',route=>permittedBrowserRequest(route.request().method(),route.request().url(),route.request().resourceType())?route.continue():route.abort());
    const page=await context.newPage();
    await login(context,page,job.credentials);
    let jobUuid=job.jobUuid;
    if(!jobUuid){
      await checkpoint({phase:'requesting'});
      jobUuid=await requestExport(context,job.from,job.to);
      try{await checkpoint({phase:'waiting',jobUuid});}catch{throw new VendtyWorkerError('uncertain');}
    }
    await Promise.all([
      waitForReport(context,jobUuid,signal),
      saveClosures&&syncClosures(context,job,saveClosures,signal).catch(()=>onClosureError?.()),
    ]);
    return await downloadReport(context,jobUuid,signal);
  }finally{
    signal?.removeEventListener('abort',abort);
    await browser.close().catch(()=>{});
  }
}
