import {v,ConvexError} from 'convex/values';
import type {QueryCtx} from './_generated/server';
import type {Doc} from './_generated/dataModel';
import {summarizeAnalytics} from '../lib/analytics.mjs';

export const filters={businessId:v.id('businesses'),from:v.string(),to:v.string(),hour:v.optional(v.string()),warehouse:v.optional(v.string()),payment:v.optional(v.string()),scope:v.optional(v.union(v.literal('all'),v.literal('external'),v.literal('internal')))};
export const breakdown=v.optional(v.union(v.literal('warehouse'),v.literal('payment')));

export function validate(args:any,maxDays?:number){
  for(const value of [args.from,args.to])if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw new ConvexError('Fecha inválida');
  if(args.from>args.to)throw new ConvexError('Rango de fechas inválido');
  if(maxDays&&(Date.parse(args.to)-Date.parse(args.from))/86400000+1>maxDays)throw new ConvexError('Selecciona un período de hasta diez años');
  if(args.hour&&!/^(0[0-9]|1[0-9]|2[0-3])$/.test(args.hour))throw new ConvexError('Hora inválida');
}

export async function coverageMetadata(ctx:QueryCtx,business:Doc<'businesses'>){
  const [ledger,gmail,inventory,activeImport]=await Promise.all([
    ctx.db.query('vendtyCoverage').withIndex('by_business',q=>q.eq('businessId',business._id)).unique(),
    ctx.db.query('gmailConnections').withIndex('by_business',q=>q.eq('businessId',business._id)).unique(),
    ctx.db.query('inventorySettings').withIndex('by_business',q=>q.eq('businessId',business._id)).unique(),
    (business.latestImportId??business.activeImportId)?ctx.db.get((business.latestImportId??business.activeImportId)!):null
  ]);
  const coverageEnd=ledger?.ranges.reduce((latest,range)=>range.to>latest?range.to:latest,'');
  const salesThrough=Math.max(inventory?.salesThrough??0,coverageEnd?Date.parse(`${coverageEnd}T00:00:00-05:00`)+86400000:0)||null;
  return {confirmedRanges:ledger?.ranges??[],freshness:{gmailLastSyncAt:gmail?.lastSyncAt??null,gmailStatus:gmail?.status??null,salesThrough,salesCoverageUpdatedAt:ledger?.updatedAt??null,salesImportCreatedAt:activeImport?.createdAt??null,salesSource:activeImport?.source??null}};
}

export function dashboardResult(headers:any[],facts:any[],args:any,business:Pick<Doc<'businesses'>,'from'|'to'|'revision'>,metadata?:Awaited<ReturnType<typeof coverageMetadata>>){
  const data=summarizeAnalytics(headers,facts,{...args,hour:args.hour??'',warehouse:args.warehouse??'',payment:args.payment??'',scope:args.scope??'all'});
  return {...data,...(metadata?{observedDays:[...new Set(headers.map(r=>r.day))],...metadata}:{}),invoiceCount:data.count,daily:data.daily.map((r:any)=>({...r,invoiceCount:r.count})),hourly:data.hourly.map((r:any)=>({...r,invoiceCount:r.count})),baskets:data.baskets.map((r:any)=>({...r,labels:r.names})),warehouses:[...new Set(headers.map(r=>r.warehouse))].sort(),paymentsOptions:[...new Set(headers.map(r=>r.payment))].sort(),from:business.from??args.from,to:business.to??args.to,revision:business.revision,coverage:'Fechas observadas en los reportes. Los días sin registros no confirman ausencia de ventas.'};
}
