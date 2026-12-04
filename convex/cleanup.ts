import {v} from 'convex/values';
import {internalMutation} from './_generated/server';
import {internal} from './_generated/api';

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
