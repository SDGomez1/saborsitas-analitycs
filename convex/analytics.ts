import {v,ConvexError} from 'convex/values';
import {query} from './_generated/server';
import {requireBusiness} from './access';
import {summarizeAnalytics} from '../lib/analytics.mjs';

const filters={businessId:v.id('businesses'),from:v.string(),to:v.string(),hour:v.optional(v.string()),warehouse:v.optional(v.string()),payment:v.optional(v.string()),scope:v.optional(v.union(v.literal('all'),v.literal('external'),v.literal('internal')))};
function validate(args:any){
  for(const value of [args.from,args.to])if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw new ConvexError('Fecha inválida');
  if(args.from>args.to)throw new ConvexError('Rango de fechas inválido');
  if(args.hour&&!/^(0[0-9]|1[0-9]|2[0-3])$/.test(args.hour))throw new ConvexError('Hora inválida');
}
export const dashboard=query({args:{...filters,includeCoverage:v.optional(v.boolean()),breakdown:v.optional(v.union(v.literal('warehouse'),v.literal('payment')))},handler:async(ctx,args)=>{
  const business=await requireBusiness(ctx,args.businessId);validate(args);
  let headers:any[]=[];let facts:any[]=[];let error:string|undefined;
  if(business.activeImportId){
    headers=await ctx.db.query('invoiceSummaries').withIndex('by_generation_day',q=>q.eq('generation',business.activeImportId!).gte('day',args.from).lte('day',args.to)).take(10001);
    facts=await ctx.db.query('facts').withIndex('by_generation_day',q=>q.eq('generation',business.activeImportId!).gte('day',args.from).lte('day',args.to)).take(12001);
    if(headers.length>10000||facts.length>12000){error='Selecciona un período más corto para consultar este volumen de datos.';headers=[];facts=[];}
  }
  const data=summarizeAnalytics(headers.map(r=>r.data),facts.map(r=>r.data),{...args,hour:args.hour??'',warehouse:args.warehouse??'',payment:args.payment??'',scope:args.scope??'all'});
  const [ledger,gmail,inventory,activeImport]=args.includeCoverage?await Promise.all([
    ctx.db.query('vendtyCoverage').withIndex('by_business',q=>q.eq('businessId',args.businessId)).unique(),
    ctx.db.query('gmailConnections').withIndex('by_business',q=>q.eq('businessId',args.businessId)).unique(),
    ctx.db.query('inventorySettings').withIndex('by_business',q=>q.eq('businessId',args.businessId)).unique(),
    business.activeImportId?ctx.db.get(business.activeImportId):null
  ]):[null,null,null,null];
  const coverageEnd=ledger?.ranges.reduce((latest,range)=>range.to>latest?range.to:latest,'');
  const salesThrough=Math.max(inventory?.salesThrough??0,coverageEnd?Date.parse(`${coverageEnd}T00:00:00-05:00`)+86400000:0)||null;
  return {...data,error,...(args.includeCoverage?{observedDays:[...new Set(headers.map(r=>r.day))],confirmedRanges:ledger?.ranges??[],freshness:{gmailLastSyncAt:gmail?.lastSyncAt??null,gmailStatus:gmail?.status??null,salesThrough,salesCoverageUpdatedAt:ledger?.updatedAt??null,salesImportCreatedAt:activeImport?.createdAt??null,salesSource:activeImport?.source??null}}:{}),invoiceCount:data.count,daily:data.daily.map((r:any)=>({...r,invoiceCount:r.count})),hourly:data.hourly.map((r:any)=>({...r,invoiceCount:r.count})),baskets:data.baskets.map((r:any)=>({...r,labels:r.names})),warehouses:[...new Set(headers.map(r=>r.data.warehouse))].sort(),paymentsOptions:[...new Set(headers.map(r=>r.data.payment))].sort(),from:business.from??args.from,to:business.to??args.to,revision:business.revision,coverage:'Fechas observadas en los reportes. Los días sin registros no confirman ausencia de ventas.'};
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
