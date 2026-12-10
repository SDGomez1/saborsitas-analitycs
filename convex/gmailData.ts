import {v} from "convex/values";
import {getAuthUserId} from "@convex-dev/auth/server";
import {internalMutation,internalQuery} from "./_generated/server";
import {requireBusiness} from "./access";
import {inventoryQuery} from "../lib/inventory-order-source.mjs";

export const createState=internalMutation({
  args:{businessId:v.id("businesses"),state:v.string()},
  handler:async(ctx,{businessId,state})=>{
    const business=await requireBusiness(ctx,businessId);
    const userId=await getAuthUserId(ctx);
    if(!userId) throw new Error("Inicia sesión para conectar Gmail.");
    await ctx.db.insert("oauthStates",{businessId,userId,state,epoch:business.gmailEpoch??0,expiresAt:Date.now()+10*60*1000});
  }
});

export const consumeState=internalMutation({
  args:{state:v.string()},
  handler:async(ctx,{state})=>{
    const saved=await ctx.db.query("oauthStates").withIndex("by_state",q=>q.eq("state",state)).unique();
    if(!saved) throw new Error("La conexión expiró. Vuelve a conectar Gmail.");
    await ctx.db.delete(saved._id);
    if(saved.expiresAt<Date.now()) throw new Error("La conexión expiró. Vuelve a conectar Gmail.");
    return {businessId:saved.businessId,userId:saved.userId,epoch:saved.epoch??0};
  }
});

export const saveConnection=internalMutation({
  args:{businessId:v.id("businesses"),userId:v.id("users"),epoch:v.number(),email:v.string(),encryptedTokens:v.string()},
  handler:async(ctx,args)=>{
    const business=await ctx.db.get(args.businessId),user=await ctx.db.get(args.userId);
    const allowed=(process.env.AUTH_ALLOWED_EMAILS??"").split(",").map(value=>value.trim().toLowerCase());
    if(!business||business.ownerId!==args.userId||!user||!allowed.includes(user.email.toLowerCase()))throw new Error("La conexión no está autorizada.");
    if((business.gmailEpoch??0)!==args.epoch)throw new Error("La conexión fue cancelada. Vuelve a conectar Gmail.");
    const previous=await ctx.db.query("gmailConnections").withIndex("by_business",q=>q.eq("businessId",args.businessId)).unique();
    if(previous) await ctx.db.delete(previous._id);
    const {userId,epoch,...fields}=args;
    const inventory=await ctx.db.query('inventorySettings').withIndex('by_business',q=>q.eq('businessId',args.businessId)).unique();
    return await ctx.db.insert("gmailConnections",{...fields,status:"connected",query:inventoryQuery(),inventoryOrdersEnabled:true,initialSync:!inventory,attempts:0});
  }
});

export const connection=internalQuery({args:{connectionId:v.id("gmailConnections")},handler:async(ctx,{connectionId})=>await ctx.db.get(connectionId)});

export const listConnections=internalQuery({args:{},handler:async(ctx)=>await ctx.db.query("gmailConnections").collect()});

export const processedMessages=internalQuery({args:{connectionId:v.id('gmailConnections'),messageIds:v.array(v.string())},handler:async(ctx,{connectionId,messageIds})=>{
  if(messageIds.length>100)throw new Error('Demasiados correos para consultar.');
  const connection=await ctx.db.get(connectionId);
  if(!connection)return [];
  const rows=await Promise.all(messageIds.map(messageId=>ctx.db.query('inventoryPurchases').withIndex('by_message',q=>q.eq('businessId',connection.businessId).eq('mailbox',connection.email).eq('messageId',messageId)).unique()));
  return rows.filter(row=>row&&(row.status==='received'||row.source!=='dispapeles'||row.order)).map(row=>row!.messageId);
}});

export const restart=internalMutation({args:{connectionId:v.id('gmailConnections')},handler:async(ctx,{connectionId})=>{
  const connection=await ctx.db.get(connectionId);
  if(!connection||connection.status==='reconnect')throw new Error('La conexión Gmail no está disponible.');
  if((connection.syncLeaseUntil??0)>Date.now())throw new Error('Espera a que termine la sincronización actual.');
  await ctx.db.patch(connectionId,{historyId:undefined,syncMode:undefined,pageToken:undefined,syncStartHistoryId:undefined,syncHistoryId:undefined,syncLeaseToken:undefined,syncLeaseUntil:0,status:'connected',lastError:undefined,attempts:0});
}});

export const claim=internalMutation({
  args:{connectionId:v.id("gmailConnections"),lease:v.string()},
  handler:async(ctx,{connectionId,lease})=>{
    const saved=await ctx.db.get(connectionId);
    if(!saved||saved.status==="reconnect"||(saved.syncLeaseUntil??0)>Date.now()) return null;
    const query=inventoryQuery();
    const upgrade=saved.inventoryOrdersEnabled&&saved.query===query?{}:{inventoryOrdersEnabled:true,query,historyId:undefined,syncMode:undefined,pageToken:undefined,syncStartHistoryId:undefined,syncHistoryId:undefined};
    await ctx.db.patch(connectionId,{...upgrade,syncLeaseUntil:Date.now()+10*60*1000,syncLeaseToken:lease,status:"syncing"});
    return {...saved,...upgrade};
  }
});

export const checkpoint=internalMutation({
  args:{connectionId:v.id("gmailConnections"),lease:v.string(),patch:v.object({encryptedTokens:v.optional(v.string()),historyId:v.optional(v.string()),syncStartHistoryId:v.optional(v.string()),syncHistoryId:v.optional(v.string()),syncMode:v.optional(v.string()),pageToken:v.optional(v.string()),initialSync:v.optional(v.boolean()),complete:v.optional(v.boolean())})},
  handler:async(ctx,{connectionId,lease,patch})=>{
    const saved=await ctx.db.get(connectionId);
    if(!saved||saved.syncLeaseToken!==lease||(saved.syncLeaseUntil??0)<=Date.now()) return false;
    const {complete,...fields}=patch;
    await ctx.db.patch(connectionId,{...fields,status:complete?"connected":"syncing",lastError:undefined,attempts:0,...(complete?{lastSyncAt:Date.now(),initialSync:false,pageToken:undefined,syncMode:undefined,syncStartHistoryId:undefined,syncHistoryId:undefined}:{}),syncLeaseUntil:0,syncLeaseToken:undefined});
    return true;
  }
});

export const fail=internalMutation({
  args:{connectionId:v.id("gmailConnections"),lease:v.string(),message:v.string(),reconnect:v.boolean()},
  handler:async(ctx,{connectionId,lease,message,reconnect})=>{
    const saved=await ctx.db.get(connectionId);
    if(!saved||saved.syncLeaseToken!==lease||(saved.syncLeaseUntil??0)<=Date.now()) return 0;
    const attempts=(saved.attempts??0)+1;
    await ctx.db.patch(connectionId,{status:reconnect?"reconnect":"error",lastError:message,attempts,syncLeaseToken:undefined,syncLeaseUntil:0});
    return attempts;
  }
});

export const expireStates=internalMutation({args:{},handler:async(ctx)=>{
  const expired=await ctx.db.query("oauthStates").withIndex("by_expiry",q=>q.lt("expiresAt",Date.now())).take(100);
  for(const row of expired) await ctx.db.delete(row._id);
}});
