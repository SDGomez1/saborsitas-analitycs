import {v,ConvexError} from 'convex/values';
import {query,internalQuery} from './_generated/server';
import {requireBusiness} from './access';
import {filters,validate,coverageMetadata,dashboardResult} from './analyticsShared';

export const dashboard=query({args:{...filters,includeProductHours:v.optional(v.boolean()),includeCoverage:v.optional(v.boolean()),breakdown:v.optional(v.union(v.literal('warehouse'),v.literal('payment')))},handler:async(ctx,args)=>{
  const business=await requireBusiness(ctx,args.businessId);validate(args,3660);
  let headers:any[]=[];let facts:any[]=[];let error:string|undefined;
  if(business.activeImportId){
    headers=await ctx.db.query('invoiceSummaries').withIndex('by_generation_day',q=>q.eq('generation',business.activeImportId!).gte('day',args.from).lte('day',args.to)).take(10001);
    facts=await ctx.db.query('facts').withIndex('by_generation_day',q=>q.eq('generation',business.activeImportId!).gte('day',args.from).lte('day',args.to)).take(12001);
    if(headers.length>10000||facts.length>12000){error='Selecciona un período más corto para consultar este volumen de datos.';headers=[];facts=[];}
  }
  const metadata=args.includeCoverage?await coverageMetadata(ctx,business):undefined;
  return {...dashboardResult(headers.map(r=>r.data),facts.map(r=>r.data),args,business,metadata),error,...(error?{errorCode:'HISTORICAL_REQUIRED'}:{})};
}});
export const invoices=query({args:{...filters,cursor:v.optional(v.string())},handler:async(ctx,args)=>{
  const business=await requireBusiness(ctx,args.businessId);validate(args);
  if(!business.activeImportId)return {page:[],cursor:null};
  let request=ctx.db.query('invoiceSummaries').withIndex('by_generation_day',q=>q.eq('generation',business.activeImportId!).gte('day',args.from).lte('day',args.to)).order('desc');
  if(args.hour)request=request.filter(q=>q.eq(q.field('data.hour'),args.hour));
  if(args.warehouse)request=request.filter(q=>q.eq(q.field('data.warehouse'),args.warehouse));
  if(args.payment)request=request.filter(q=>q.eq(q.field('data.payment'),args.payment));
  if(args.scope&&args.scope!=='all')request=request.filter(q=>q.eq(q.field('data.internal'),args.scope==='internal'));
  const result=await request.paginate({numItems:50,cursor:args.cursor??null});
  const page=await Promise.all(result.page.map(async(row)=>{
    const detail=await ctx.db.query('invoiceLines').withIndex('by_invoice',q=>q.eq('generation',row.generation).eq('invoiceKey',row.key)).unique();
    return {...row.data,_id:row._id,hasDetails:!!detail&&detail.expiresAt>Date.now()};
  }));
  return {page,cursor:result.isDone?null:result.continueCursor};
}});
export const invoice=query({args:{businessId:v.id('businesses'),invoiceId:v.id('invoiceSummaries')},handler:async(ctx,{businessId,invoiceId})=>{
  const business=await requireBusiness(ctx,businessId);
  const row=await ctx.db.get(invoiceId);
  if(!row)return null;
  if(row.businessId!==businessId)throw new ConvexError('Factura no autorizada');
  if(row.generation!==business.activeImportId)return null;
  const detail=await ctx.db.query('invoiceLines').withIndex('by_invoice',q=>q.eq('generation',row.generation).eq('invoiceKey',row.key)).unique();
  return {summary:row.data,lines:detail&&detail.expiresAt>Date.now()?detail.data:null};
}});

export const historicalContext=internalQuery({args:{businessId:v.id('businesses')},handler:async(ctx,{businessId})=>{
  const business=await requireBusiness(ctx,businessId);
  return {business,metadata:await coverageMetadata(ctx,business)};
}});

export const reportContext=query({args:{businessId:v.id('businesses')},handler:async(ctx,{businessId})=>{
  const business=await requireBusiness(ctx,businessId);
  return {revision:business.revision,snapshotReady:!!business.snapshotKey&&!!business.snapshotVersion,metadata:await coverageMetadata(ctx,business)};
}});
