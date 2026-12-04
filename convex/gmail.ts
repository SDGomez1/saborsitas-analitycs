import {v} from "convex/values";
import {action,httpAction,internalAction,mutation,query} from "./_generated/server";
import {internal} from "./_generated/api";
import {requireBusiness} from "./access";

export const status=query({args:{businessId:v.id("businesses")},handler:async(ctx,{businessId})=>{
  await requireBusiness(ctx,businessId);
  const row=await ctx.db.query("gmailConnections").withIndex("by_business",q=>q.eq("businessId",businessId)).unique();
  return row?{email:row.email,status:row.status,query:row.query,lastSyncAt:row.lastSyncAt,lastError:row.lastError,initialSync:row.initialSync}:null;
}});

export const connect=action({args:{businessId:v.id("businesses")},handler:async(ctx,args):Promise<string>=>{
  await ctx.runQuery(internal.businesses.authorize,args);
  return await ctx.runAction(internal.gmailActions.connect,args);
}});

export const sync=mutation({args:{businessId:v.id("businesses")},handler:async(ctx,{businessId})=>{
  await requireBusiness(ctx,businessId);
  const row=await ctx.db.query("gmailConnections").withIndex("by_business",q=>q.eq("businessId",businessId)).unique();
  if(!row) throw new Error("Conecta Gmail primero.");
  if(row.status==="reconnect") throw new Error("Vuelve a conectar Gmail para renovar el permiso.");
  await ctx.scheduler.runAfter(0,internal.gmailActions.syncMailbox,{connectionId:row._id});
}});

export const disconnect=mutation({args:{businessId:v.id("businesses")},handler:async(ctx,{businessId})=>{
  const business=await requireBusiness(ctx,businessId);
  await ctx.db.patch(businessId,{gmailEpoch:(business.gmailEpoch??0)+1});
  const row=await ctx.db.query("gmailConnections").withIndex("by_business",q=>q.eq("businessId",businessId)).unique();
  if(row) await ctx.db.delete(row._id);
  const states=await ctx.db.query("oauthStates").withIndex("by_business",q=>q.eq("businessId",businessId)).collect();
  for(const state of states) await ctx.db.delete(state._id);
}});

export const callback=httpAction(async(ctx,request)=>{
  const url=new URL(request.url);
  const state=url.searchParams.get("state"),code=url.searchParams.get("code");
  let result="error";
  if(state&&code&&!url.searchParams.has("error")){
    try {await ctx.runAction(internal.gmailActions.exchange,{state,code});result="connected";} catch {result="error";}
  }
  const site=process.env.SITE_URL;
  if(!site) return new Response("Falta configurar la URL de la aplicación.",{status:503});
  return new Response(null,{status:302,headers:{Location:`${site.replace(/\/$/,"")}/?gmail=${result}`,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
});

export const syncAll=internalAction({args:{},handler:async(ctx):Promise<void>=>{
  const connections=await ctx.runQuery(internal.gmailData.listConnections,{});
  for(const row of connections) if(row.status!=="reconnect") await ctx.scheduler.runAfter(0,internal.gmailActions.syncMailbox,{connectionId:row._id});
  await ctx.runMutation(internal.gmailData.expireStates,{});
}});
