import {readFile} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {exportVendtyReport,safeFailureCode,VendtyWorkerError} from '../lib/vendty-browser.mjs';

const root=new URL('../',import.meta.url);
const fileValues=await readFile(new URL('.env.local',root),'utf8').then(parseEnv).catch(error=>{if(error.code==='ENOENT')return {};throw error;});
const config={...fileValues,...process.env};
const site=new URL(config.NEXT_PUBLIC_CONVEX_SITE_URL??'http://invalid');
const token=config.VENDTY_WORKER_TOKEN;
const runId=config.VENDTY_RUN_ID;
const launchToken=config.VENDTY_LAUNCH_TOKEN;
if((!!runId)!=(!!launchToken)||runId&&!/^[a-z0-9]{16,64}$/.test(runId)||launchToken&&!/^[a-zA-Z0-9-]{16,64}$/.test(launchToken))throw new Error('Invalid worker launch configuration');
if(site.protocol!=='https:'||!site.hostname.endsWith('.convex.site')||site.username||site.password||site.port||site.pathname!=='/'||!token||token.length<40){
  process.stderr.write('Configura NEXT_PUBLIC_CONVEX_SITE_URL y VENDTY_WORKER_TOKEN para iniciar la automatización.\n');process.exit(1);
}
if(process.argv.slice(2).some(arg=>arg!=='--once')){process.stderr.write('Argumento inválido. Usa --once para ejecutar un solo trabajo.\n');process.exit(1);}
const stop=new AbortController();
const deadline=runId?setTimeout(()=>stop.abort(),40*60*1000):undefined;
deadline?.unref();
for(const event of ['SIGINT','SIGTERM'])process.once(event,()=>stop.abort());
const output=(event,runId)=>process.stdout.write(`${JSON.stringify({time:new Date().toISOString(),event,...(runId?{runId}:{})})}\n`);

async function api(path,payload,signal=stop.signal){
  const response=await fetch(new URL(`/vendty/${path}`,site),{method:'POST',redirect:'error',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
  if(!response.ok)throw new VendtyWorkerError('worker');
  const value=await response.json();
  if(path!=='claim'&&path!=='upload'&&value?.ok!==true)throw new VendtyWorkerError('worker');
  return value;
}

async function upload(bytes,signed,signal){
  let url;try{url=new URL(signed.url);}catch{throw new VendtyWorkerError('download');}
  if(url.protocol!=='https:'||url.username||url.password||url.port||!/^([a-z0-9.-]+\.)?s3[.-][a-z0-9-]+\.amazonaws\.com$/.test(url.hostname)||!signed.fields||typeof signed.fields!=='object')throw new VendtyWorkerError('download');
  const data=new FormData();
  for(const [key,value] of Object.entries(signed.fields)){if(typeof value!=='string')throw new VendtyWorkerError('download');data.append(key,value);}
  data.append('file',new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'transacciones.xlsx');
  const response=await fetch(url,{method:'POST',body:data,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])});
  await response.body?.cancel();
  if(!response.ok)throw new VendtyWorkerError('download');
}

async function processJob(job){
  if(typeof job?.runId!=='string'||typeof job.lease!=='string')throw new VendtyWorkerError('worker');
  const base={runId:job.runId,lease:job.lease};
  const active=new AbortController();
  const signal=AbortSignal.any([stop.signal,active.signal]);
  const heartbeat=(async()=>{
    try{while(!signal.aborted){await delay(30000,undefined,{signal});await api('heartbeat',base,signal);}}
    catch{if(!signal.aborted)active.abort();}
  })();
  output('started',job.runId);
  try{
    const bytes=await exportVendtyReport(job,{
      signal,
      checkpoint:patch=>api('checkpoint',{...base,...patch},signal),
      saveClosures:closures=>api('closures',{...base,closures},signal),
      onClosureError:()=>output('closures_failed',job.runId),
    });
    signal.throwIfAborted();
    const signed=await api('upload',{...base,size:bytes.length},signal);
    await upload(bytes,signed,signal);
    await api('complete',base,signal);
    output('import_queued',job.runId);
  }catch(error){
    const code=safeFailureCode(error);
    if(!signal.aborted){await api('fail',{...base,code},signal).catch(()=>{});output(code,job.runId);}
    else output('stopped',job.runId);
    if(process.argv.includes('--once')&&!stop.signal.aborted)process.exitCode=1;
  }finally{active.abort();await heartbeat;}
}

output('worker_started');
do{
  try{
    const job=await api('claim',runId?{runId,launchToken}:{});
    if(job)await processJob(job);
    else if(process.argv.includes('--once'))output('no_pending_run');
  }catch{if(!stop.signal.aborted){output('connection_failed');if(process.argv.includes('--once'))process.exitCode=1;}}
  if(process.argv.includes('--once')||stop.signal.aborted)break;
  await delay(60000,undefined,{signal:stop.signal}).catch(()=>{});
}while(!stop.signal.aborted);
output('worker_stopped');
clearTimeout(deadline);
