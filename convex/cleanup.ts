import {v} from 'convex/values';
import {internalMutation} from './_generated/server';
import {internal} from './_generated/api';
import {dispapelesPeriod} from '../lib/dispapeles-source.mjs';

export const dispapelesOutsideYear=internalMutation({args:{businessId:v.id('businesses'),invoices:v.array(v.object({id:v.id('inventoryPurchases'),orderNumber:v.string(),confirmedAt:v.string()}))},handler:async(ctx,{businessId,invoices})=>{
  if(invoices.length>100)throw new Error('Demasiadas facturas para limpiar.');
  const {year}=dispapelesPeriod();
  let removed=0;
  for(const invoice of invoices){
    const row=await ctx.db.get(invoice.id);
    if(!row)continue;
    if(row.businessId!==businessId||row.source!=='dispapeles'||row.orderNumber!==invoice.orderNumber||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(invoice.confirmedAt)||invoice.confirmedAt.startsWith(`${year}-`)||(row.order&&row.order.confirmedAt!==invoice.confirmedAt))throw new Error('La factura no corresponde a la limpieza solicitada.');
    await ctx.db.delete(row._id);
    removed++;
  }
  return removed;
}});

async function clear(ctx:any,generation:any){
  const record=await ctx.db.get(generation);if(!record)return true;
  const business=await ctx.db.get(record.businessId);if(business?.activeImportId===generation)return true;
  const invoices=await ctx.db.query('invoiceSummaries').withIndex('by_generation_day',(q:any)=>q.eq('generation',generation)).take(200);
  const facts=await ctx.db.query('facts').withIndex('by_generation_day',(q:any)=>q.eq('generation',generation)).take(200);
  const lines=await ctx.db.query('invoiceLines').withIndex('by_invoice',(q:any)=>q.eq('generation',generation)).take(100);
  for(const row of [...invoices,...facts,...lines])await ctx.db.delete(row._id);
  return invoices.length<200&&facts.length<200&&lines.length<100;
}
export const generation=internalMutation({args:{generation:v.id('imports')},handler:async(ctx,args)=>{const row=await ctx.db.get(args.generation);if(!row||['cleaning','processing','queued'].includes(row.status))return;if(!await clear(ctx,args.generation))await ctx.scheduler.runAfter(0,internal.cleanup.generation,args);}});
export const staging=internalMutation({args:{generation:v.id('imports')},handler:async(ctx,args)=>{
  const record=await ctx.db.get(args.generation);if(!record||record.status!=='cleaning')return;
  if(!await clear(ctx,args.generation)){await ctx.scheduler.runAfter(0,internal.cleanup.staging,args);return;}
  await ctx.db.patch(args.generation,{status:'queued'});
  await ctx.scheduler.runAfter(0,internal.imports.dispatch,{businessId:record.businessId});
}});
export const expired=internalMutation({args:{},handler:async(ctx)=>{
  const rows=await ctx.db.query('invoiceLines').withIndex('by_expiry',q=>q.lt('expiresAt',Date.now())).take(200);
  for(const row of rows)await ctx.db.delete(row._id);
  if(rows.length===200)await ctx.scheduler.runAfter(0,internal.cleanup.expired,{});
  const states=await ctx.db.query('oauthStates').withIndex('by_expiry',q=>q.lt('expiresAt',Date.now())).take(100);
  for(const row of states)await ctx.db.delete(row._id);
}});
