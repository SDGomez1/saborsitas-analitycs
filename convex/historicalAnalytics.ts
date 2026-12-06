'use node';

import {v,ConvexError} from 'convex/values';
import {action} from './_generated/server';
import {internal} from './_generated/api';
import {readObject,objectPrefix,assertObjectKey} from './aws';
import {filters,breakdown,validate,dashboardResult} from './analyticsShared';
import {previousPeriod} from '../lib/period-comparison.mjs';

export const calculate=action({
  args:{...filters,breakdown,includeProductHours:v.optional(v.boolean()),comparison:v.optional(v.boolean())},
  handler:async(ctx,args):Promise<{current:ReturnType<typeof dashboardResult>,previous?:ReturnType<typeof dashboardResult>}>=>{
    validate(args,3660);
    const {business,metadata}=await ctx.runQuery(internal.analytics.historicalContext,{businessId:args.businessId});
    let snapshot:{invoices:any[],facts:any[]}={invoices:[],facts:[]};
    if(business.snapshotKey){
      assertObjectKey(business.snapshotKey);
      if(!business.snapshotKey.startsWith(`${objectPrefix('snapshots')}${business._id}/`)||!business.snapshotVersion)throw new ConvexError('La revisión histórica no está disponible.');
      const stored=JSON.parse((await readObject(business.snapshotKey,business.snapshotVersion,100*1024*1024)).toString('utf8'));
      if(stored.version!==1||!Array.isArray(stored.invoices)||!Array.isArray(stored.facts))throw new ConvexError('El formato del historial no es compatible.');
      snapshot=stored;
    }else if(business.activeImportId){
      throw new ConvexError('No hay un archivo histórico disponible para esta revisión.');
    }
    const summarize=(period:typeof args)=>dashboardResult(
      snapshot.invoices.filter(row=>row.day>=period.from&&row.day<=period.to),
      snapshot.facts.filter(row=>row.day>=period.from&&row.day<=period.to),
      period,business,metadata
    );
    const current=summarize(args);
    const previous=args.comparison?summarize({...args,...previousPeriod(args.from,args.to)}):undefined;
    const result={current,...(previous?{previous}:{})};
    if(Buffer.byteLength(JSON.stringify(result),'utf8')>12*1024*1024)throw new ConvexError('El resultado histórico es demasiado grande. Reduce el período o aplica filtros.');
    await ctx.runQuery(internal.analytics.historicalContext,{businessId:args.businessId});
    return result;
  }
});
