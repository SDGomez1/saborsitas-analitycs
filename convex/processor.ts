'use node';

import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {v} from 'convex/values';
import {internalAction} from './_generated/server';
import {internal} from './_generated/api';
import {parseWorkbook,fingerprintInvoice} from '../lib/pipeline.mjs';
import {buildFacts} from '../lib/analytics.mjs';
import {readObject,putObject,copySnapshotForDelivery,objectPrefix} from './aws';

export const prepare=internalAction({args:{importId:v.id('imports')},handler:async(ctx,{importId}):Promise<void>=>{
  const {record,business}=await ctx.runMutation(internal.imports.begin,{importId});
  if(!record||record.status==='published'||record.snapshotKey)return;
  const bytes=await readObject(record.objectKey,record.versionId);
  let parsed;
  try{
    const declared=record.source==='vendty'&&!!record.reportFrom&&!!record.reportTo;
    parsed=await parseWorkbook(bytes,record.filename,{allowEmpty:declared});
    if(declared&&parsed.invoices.some(invoice=>invoice.day<record.reportFrom!||invoice.day>record.reportTo!))throw new Error('El Excel contiene ventas fuera del período solicitado.');
  }catch(error){throw new Error('VALIDATION: '+(error instanceof Error?error.message:'Reporte inválido'));}
  let previous:any={invoices:[],sourceIds:[]};
  if(business.snapshotKey)previous=JSON.parse((await readObject(business.snapshotKey,business.snapshotVersion,100*1024*1024)).toString('utf8'));
  const invoices=new Map<string,any>(previous.invoices.map((i:any)=>[i.key,i]));
  const conflicts:string[]=[];
  for(const invoice of parsed.invoices){
    const old=invoices.get(invoice.key);
    if(old&&fingerprintInvoice(old)!==fingerprintInvoice(invoice)&&!record.allowReplacement)conflicts.push(`${invoice.warehouse} / ${invoice.number}`);
    invoices.set(invoice.key,invoice);
  }
  if(conflicts.length)throw new Error(`CONFLICT: ${conflicts.length} facturas diferentes comparten identificador: ${conflicts.slice(0,8).join(', ')}. Confirma que son correcciones del mismo documento antes de reemplazarlas.`);
  const all=[...invoices.values()].sort((a,b)=>a.timestamp.localeCompare(b.timestamp)||a.key.localeCompare(b.key));
  const facts=buildFacts(all);
  const reusedGeneration=business.activeImportId&&isDeepStrictEqual(previous.invoices,all)&&isDeepStrictEqual(previous.facts,facts)?business.activeImportId:undefined;
  const sourceIds=[...new Set([...previous.sourceIds,importId])];
  const snapshot={version:1,parserVersion:1,sourceIds,invoices:all,facts};
  const payload=Buffer.from(JSON.stringify(snapshot));
  if(payload.length>100*1024*1024)throw new Error('VALIDATION: El historial supera el tamaño admitido para esta versión');
  const snapshotKey=`${objectPrefix('snapshots')}${record.businessId}/${importId}.json`;
  const saved=await putObject(snapshotKey,payload,'application/json');
  try{await copySnapshotForDelivery(snapshotKey,saved.versionId!);}catch{console.warn('No se pudo preparar la copia CloudFront; la revisión original sigue disponible en S3.');}
  await ctx.runMutation(internal.imports.prepared,{importId,snapshotKey,snapshotVersion:saved.versionId,sha256:createHash('sha256').update(bytes).digest('hex'),from:all[0]?.day??record.reportFrom!,to:all[all.length-1]?.day??record.reportTo!,invoiceCount:parsed.invoices.length,lineCount:parsed.invoices.reduce((n,i)=>n+i.lines.length,0),expectedInvoices:all.length,expectedFacts:facts.length,...(reusedGeneration?{reusedGeneration}:{}),sourceIds,footer:parsed.footer});
}});
export const stage=internalAction({args:{importId:v.id('imports')},handler:async(ctx,{importId}):Promise<void>=>{
  const record=await ctx.runQuery(internal.imports.get,{importId});
  if(!record?.snapshotKey)throw new Error('Falta la revisión preparada');
  if(record.status==='published'||record.reusedGeneration)return;
  const snapshot=JSON.parse((await readObject(record.snapshotKey,record.snapshotVersion,100*1024*1024)).toString('utf8'));
  for(let offset=record.stagedInvoices??0;offset<snapshot.invoices.length;){
    const batch:any[]=[];let bytes=0;
    while(offset+batch.length<snapshot.invoices.length&&batch.length<100){const item:any=snapshot.invoices[offset+batch.length];const size=JSON.stringify(item).length*2;if(size>700000)throw new Error('VALIDATION: Factura demasiado grande');if(batch.length&&bytes+size>1500000)break;batch.push(item);bytes+=size;}
    await ctx.runMutation(internal.imports.stageInvoices,{importId,offset,invoices:batch});offset+=batch.length;
  }
  for(let offset=record.stagedFacts??0;offset<snapshot.facts.length;offset+=200)await ctx.runMutation(internal.imports.stageFacts,{importId,offset,facts:snapshot.facts.slice(offset,offset+200)});
}});
