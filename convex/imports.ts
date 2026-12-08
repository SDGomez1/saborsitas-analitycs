import {v,ConvexError} from 'convex/values';
import {query,mutation,internalQuery,internalMutation} from './_generated/server';
import {internal} from './_generated/api';
import {requireBusiness} from './access';
import {workflow} from './workflows';
import {requireVendtyRun,confirmVendtyCoverage,blockVendtyCoverage} from './vendty';

async function requireDeliveryLease(ctx:any,businessId:any,connectionId:any,lease:any){
  const connection=connectionId?await ctx.db.get(connectionId):null;
  if(!connection||connection.businessId!==businessId||!lease||connection.syncLeaseToken!==lease||(connection.syncLeaseUntil??0)<=Date.now())throw new Error('La conexión Gmail fue cancelada o su turno expiró');
}

export const list=query({args:{businessId:v.id('businesses')},handler:async(ctx,{businessId})=>{
  await requireBusiness(ctx,businessId);
  const rows=await ctx.db.query('imports').withIndex('by_business',q=>q.eq('businessId',businessId)).order('desc').take(100);
  return rows.map(({_id,filename,status,createdAt,error,from,to,invoiceCount,lineCount,source})=>({_id,filename,status,createdAt,error,from,to,invoiceCount,lineCount,source}));
}});
export const authorize=internalQuery({args:{importId:v.id('imports')},handler:async(ctx,{importId})=>{
  const record=await ctx.db.get(importId);
  if(!record)throw new ConvexError('Importación no encontrada');
  await requireBusiness(ctx,record.businessId);
  return record;
}});
export const get=internalQuery({args:{importId:v.id('imports')},handler:async(ctx,{importId})=>ctx.db.get(importId)});
export const reserve=internalMutation({args:{businessId:v.id('businesses'),filename:v.string(),size:v.number(),objectKey:v.string(),source:v.union(v.literal('upload'),v.literal('gmail'),v.literal('vendty')),deliveryKey:v.optional(v.string()),connectionId:v.optional(v.id('gmailConnections')),vendtyRunId:v.optional(v.id('vendtyRuns')),lease:v.optional(v.string())},handler:async(ctx,args)=>{
  if(!await ctx.db.get(args.businessId))throw new Error('Negocio no encontrado');
  if(args.source==='gmail')await requireDeliveryLease(ctx,args.businessId,args.connectionId,args.lease);
  if(args.source==='vendty'){
    const run=await requireVendtyRun(ctx,args.vendtyRunId,args.lease);
    if(run.businessId!==args.businessId||!run.jobUuid)throw new Error('Reporte Vendty no autorizado.');
    if(run.importId)return run.importId;
  }
  if(args.deliveryKey){const prior=await ctx.db.query('imports').withIndex('by_delivery',q=>q.eq('businessId',args.businessId).eq('deliveryKey',args.deliveryKey)).unique();if(prior)return prior._id;}
  const {connectionId,vendtyRunId,lease,...record}=args;
  const run=args.source==='vendty'&&vendtyRunId?await ctx.db.get(vendtyRunId):null;
  const importId=await ctx.db.insert('imports',{...record,...(run?{reportFrom:run.from,reportTo:run.to}:{}),status:'uploading',createdAt:Date.now()});
  if(args.source==='vendty'&&vendtyRunId)await ctx.db.patch(vendtyRunId,{importId,phase:'uploading'});
  return importId;
}});
export const received=internalMutation({args:{importId:v.id('imports'),objectKey:v.string(),versionId:v.optional(v.string()),sha256:v.optional(v.string()),connectionId:v.optional(v.id('gmailConnections')),vendtyRunId:v.optional(v.id('vendtyRuns')),lease:v.optional(v.string())},handler:async(ctx,{importId,connectionId,vendtyRunId,lease,...args})=>{
  const record=await ctx.db.get(importId);
  if(!record)throw new Error('Importación no encontrada');
  if(record.source==='gmail')await requireDeliveryLease(ctx,record.businessId,connectionId,lease);
  if(record.source==='vendty'){
    const run=await requireVendtyRun(ctx,vendtyRunId,lease);
    if(run.importId!==importId||run.businessId!==record.businessId)throw new Error('Reporte Vendty no autorizado.');
  }
  if(record.status!=='uploading')return;
  await ctx.db.patch(importId,{...args,status:'queued'});
  if(record.source==='vendty'&&vendtyRunId)await ctx.db.patch(vendtyRunId,{status:'completed',completedAt:Date.now(),lease:undefined,leaseUntil:undefined});
  await ctx.scheduler.runAfter(0,internal.imports.dispatch,{businessId:record.businessId});
}});
export const dispatch=internalMutation({args:{businessId:v.id('businesses')},handler:async(ctx,{businessId})=>{
  const business=await ctx.db.get(businessId);if(!business)return;
  if(business.processingImportId)return;
  const next=await ctx.db.query('imports').withIndex('by_business_status',q=>q.eq('businessId',businessId).eq('status','queued')).first();
  if(!next)return;
  await ctx.db.patch(businessId,{processingImportId:next._id});
  const workflowId=await workflow.start(ctx,internal.workflows.process,{importId:next._id},{onComplete:internal.workflows.completed,context:{importId:next._id}});
  await ctx.db.patch(next._id,{workflowId});
}});
async function restart(ctx:any,importId:any,allowReplacement:boolean){
  const record=await ctx.db.get(importId);
  if(!record)throw new ConvexError('Importación no encontrada');
  await requireBusiness(ctx,record.businessId);
  if(!['failed','quarantined','conflict'].includes(record.status))throw new ConvexError('La importación no se puede reiniciar');
  if(allowReplacement&&record.status!=='conflict')throw new ConvexError('No hay correcciones pendientes');
  await ctx.db.patch(importId,{status:'cleaning',error:undefined,allowReplacement,baseRevision:undefined,snapshotKey:undefined,snapshotVersion:undefined,reusedGeneration:undefined,stagedInvoices:0,stagedFacts:0});
  await ctx.scheduler.runAfter(0,internal.cleanup.staging,{generation:importId});
}
export const retry=mutation({args:{importId:v.id('imports')},handler:async(ctx,{importId})=>restart(ctx,importId,false)});
export const approveReplacement=mutation({args:{importId:v.id('imports')},handler:async(ctx,{importId})=>restart(ctx,importId,true)});
export const reject=internalMutation({args:{importId:v.id('imports'),message:v.string()},handler:async(ctx,{importId,message})=>{
  const record=await ctx.db.get(importId);if(record&&record.status!=='published')await ctx.db.patch(importId,{status:'quarantined',error:message.slice(0,1000)});
}});
export const begin=internalMutation({args:{importId:v.id('imports')},handler:async(ctx,{importId})=>{
  const record=await ctx.db.get(importId);if(!record)throw new Error('Importación no encontrada');
  const business=await ctx.db.get(record.businessId);if(!business)throw new Error('Negocio no encontrado');
  if(record.status==='published')return {record,business};
  if(business.processingImportId!==importId)throw new Error('La importación no tiene el turno de procesamiento');
  if(!['queued','processing'].includes(record.status))throw new Error('Estado de importación inválido');
  if(record.baseRevision===undefined)await ctx.db.patch(importId,{status:'processing',baseRevision:business.revision,stagedInvoices:0,stagedFacts:0});
  return {record:await ctx.db.get(importId),business};
}});
export const prepared=internalMutation({args:{importId:v.id('imports'),snapshotKey:v.string(),snapshotVersion:v.optional(v.string()),sha256:v.string(),from:v.string(),to:v.string(),invoiceCount:v.number(),lineCount:v.number(),expectedInvoices:v.number(),expectedFacts:v.number(),reusedGeneration:v.optional(v.id('imports')),sourceIds:v.array(v.id('imports')),footer:v.any()},handler:async(ctx,{importId,...args})=>ctx.db.patch(importId,args)});
export const fail=internalMutation({args:{importId:v.id('imports'),message:v.string()},handler:async(ctx,{importId,message})=>{
  const record=await ctx.db.get(importId);if(!record||record.status==='published')return;
  const kind=message.includes('CONFLICT:')?'conflict':message.includes('VALIDATION:')?'quarantined':'failed';
  const start=kind==='conflict'?message.indexOf('CONFLICT:'):kind==='quarantined'?message.indexOf('VALIDATION:'):0;
  await ctx.db.patch(importId,{status:kind,error:message.slice(start,start+1500)});
  if(record.source==='vendty')await blockVendtyCoverage(ctx,importId);
  const business=await ctx.db.get(record.businessId);
  if(business?.processingImportId===importId){await ctx.db.patch(business._id,{processingImportId:undefined});await ctx.scheduler.runAfter(0,internal.imports.dispatch,{businessId:business._id});}
  await ctx.scheduler.runAfter(0,internal.cleanup.generation,{generation:importId});
}});
export const stageInvoices=internalMutation({args:{importId:v.id('imports'),offset:v.number(),invoices:v.array(v.any())},handler:async(ctx,{importId,offset,invoices})=>{
  const record=await ctx.db.get(importId);if(!record||record.status!=='processing')throw new Error('Importación inactiva');
  if((record.stagedInvoices??0)>offset)return;
  if((record.stagedInvoices??0)!==offset)throw new Error('Lote fuera de orden');
  for(const invoice of invoices){
    const {lines,...data}=invoice;
    await ctx.db.insert('invoiceSummaries',{businessId:record.businessId,generation:importId,key:data.key,day:data.day,data});
    const expiresAt=Date.parse(data.day+'T00:00:00-05:00')+91*86400000;
    if(expiresAt>Date.now())await ctx.db.insert('invoiceLines',{businessId:record.businessId,generation:importId,invoiceKey:data.key,expiresAt,data:lines});
  }
  await ctx.db.patch(importId,{stagedInvoices:offset+invoices.length});
}});
export const stageFacts=internalMutation({args:{importId:v.id('imports'),offset:v.number(),facts:v.array(v.any())},handler:async(ctx,{importId,offset,facts})=>{
  const record=await ctx.db.get(importId);if(!record||record.status!=='processing')throw new Error('Importación inactiva');
  if((record.stagedFacts??0)>offset)return;
  if((record.stagedFacts??0)!==offset)throw new Error('Lote fuera de orden');
  for(let i=0;i<facts.length;i++)await ctx.db.insert('facts',{businessId:record.businessId,generation:importId,ordinal:offset+i,day:facts[i].day,kind:facts[i].kind,data:facts[i]});
  await ctx.db.patch(importId,{stagedFacts:offset+facts.length});
}});
export const publish=internalMutation({args:{importId:v.id('imports')},handler:async(ctx,{importId})=>{
  const record=await ctx.db.get(importId);if(!record)throw new Error('Importación no encontrada');
  if(record.status==='published')return;
  const business=await ctx.db.get(record.businessId);
  if(!business||business.revision!==record.baseRevision)throw new Error('Los datos cambiaron durante la importación. Reintenta para incluir la revisión más reciente.');
  if(record.status!=='processing'||!record.snapshotKey||(!record.reusedGeneration&&(record.stagedInvoices!==record.expectedInvoices||record.stagedFacts!==record.expectedFacts)))throw new Error('La revisión está incompleta');
  const previousGeneration=business.activeImportId;
  if(record.reusedGeneration){
    const reused=await ctx.db.get(record.reusedGeneration);
    if(record.reusedGeneration!==previousGeneration||!reused||reused.businessId!==record.businessId||reused.status!=='published'||reused.expectedInvoices!==record.expectedInvoices||reused.expectedFacts!==record.expectedFacts)throw new Error('La revisión reutilizada no está disponible');
  }
  if(business.processingImportId!==importId)throw new Error('La importación perdió el turno de publicación');
  await ctx.db.patch(business._id,{revision:business.revision+1,activeImportId:record.reusedGeneration??importId,latestImportId:importId,processingImportId:undefined,from:record.from,to:record.to,snapshotKey:record.snapshotKey,snapshotVersion:record.snapshotVersion});
  await ctx.db.patch(importId,{status:'published',error:undefined});
  if(record.source==='vendty')await confirmVendtyCoverage(ctx,importId);
  if(previousGeneration&&previousGeneration!==(record.reusedGeneration??importId))await ctx.scheduler.runAfter(0,internal.cleanup.generation,{generation:previousGeneration});
  await ctx.scheduler.runAfter(0,internal.imports.dispatch,{businessId:business._id});
}});
