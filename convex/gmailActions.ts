"use node";

import {randomBytes} from "node:crypto";
import {v} from "convex/values";
import {internalAction} from "./_generated/server";
import {internal} from "./_generated/api";
import {decryptTokens,encryptTokens,tokenKey} from "../lib/gmail-security.mjs";
import {inventoryOrderNumber} from "../lib/inventory-order-source.mjs";
import {InventoryOrderError,MAX_ORDER_BYTES,orderHtmlPart,decodeOrderBody,parseInventoryOrder} from "../lib/inventory-order-parser.mjs";
import {dispapelesInvoiceNumber,dispapelesZipParts,dispapelesPeriod} from "../lib/dispapeles-source.mjs";
import {MAX_INVOICE_BYTES,decodeInvoiceAttachment,parseDispapelesInvoice} from "../lib/dispapeles-parser.mjs";

const SCOPE="https://www.googleapis.com/auth/gmail.readonly";
const API="https://gmail.googleapis.com/gmail/v1/users/me";

function config(){
  const clientId=process.env.GMAIL_CLIENT_ID,clientSecret=process.env.GMAIL_CLIENT_SECRET,site=process.env.CONVEX_SITE_URL;
  if(!clientId||!clientSecret||!site)throw new Error("Falta configurar la conexión de Gmail.");
  return {clientId,clientSecret,redirectUri:`${site}/gmail/callback`,key:tokenKey(process.env.TOKEN_ENCRYPTION_KEY)};
}

class GmailError extends Error {
  constructor(public status:number,public reconnect=false){super(reconnect?"El permiso de Gmail expiró. Vuelve a conectar la cuenta.":"No se pudo sincronizar Gmail. Se volverá a intentar.");}
}

async function google(url:string,accessToken:string){
  const response=await fetch(url,{headers:{Authorization:`Bearer ${accessToken}`},signal:AbortSignal.timeout(30000)});
  if(!response.ok){
    const failure=await response.json().catch(()=>null);
    const reasons=[...(failure?.error?.errors??[]).map((entry:any)=>entry.reason),...(failure?.error?.details??[]).map((entry:any)=>entry.reason)];
    const reconnect=response.status===401||response.status===403&&reasons.some(reason=>['authError','insufficientPermissions','ACCESS_TOKEN_SCOPE_INSUFFICIENT'].includes(reason));
    throw new GmailError(response.status,reconnect);
  }
  return await response.json();
}

export const connect=internalAction({args:{businessId:v.id("businesses")},handler:async(ctx,{businessId}):Promise<string>=>{
  const settings=config(),state=randomBytes(32).toString("base64url");
  await ctx.runMutation(internal.gmailData.createState,{businessId,state});
  const params=new URLSearchParams({client_id:settings.clientId,redirect_uri:settings.redirectUri,response_type:"code",scope:SCOPE,access_type:"offline",prompt:"consent",state});
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}});

export const exchange=internalAction({args:{state:v.string(),code:v.string()},handler:async(ctx,{state,code}):Promise<void>=>{
  const settings=config();
  const saved=await ctx.runMutation(internal.gmailData.consumeState,{state});
  await ctx.runQuery(internal.businesses.authorizeUser,{businessId:saved.businessId,userId:saved.userId});
  const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,client_id:settings.clientId,client_secret:settings.clientSecret,redirect_uri:settings.redirectUri,grant_type:"authorization_code"}),signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error("No se pudo autorizar Gmail. Vuelve a conectar la cuenta.");
  const received=await response.json();
  if(!received.access_token||!received.refresh_token||!String(received.scope??"").split(" ").includes(SCOPE))throw new Error("Gmail no concedió acceso de lectura permanente.");
  const profile=await google(`${API}/profile`,received.access_token);
  const encryptedTokens=encryptTokens({accessToken:received.access_token,refreshToken:received.refresh_token,expiresAt:Date.now()+Number(received.expires_in??3600)*1000},settings.key);
  const connectionId=await ctx.runMutation(internal.gmailData.saveConnection,{businessId:saved.businessId,userId:saved.userId,epoch:saved.epoch,email:profile.emailAddress,encryptedTokens});
  await ctx.scheduler.runAfter(0,internal.gmailActions.syncMailbox,{connectionId});
}});

export const syncMailbox=internalAction({args:{connectionId:v.id("gmailConnections")},handler:async(ctx,{connectionId}):Promise<void>=>{
  const lease=randomBytes(24).toString("base64url");
  const connection=await ctx.runMutation(internal.gmailData.claim,{connectionId,lease});
  if(!connection)return;
  try{
    const settings=config();
    let tokens=decryptTokens(connection.encryptedTokens,settings.key);
    if(tokens.expiresAt<Date.now()+60000){
      const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:settings.clientId,client_secret:settings.clientSecret,refresh_token:tokens.refreshToken,grant_type:"refresh_token"}),signal:AbortSignal.timeout(30000)});
      if(!response.ok)throw new GmailError(response.status,response.status===400||response.status===401);
      const refreshed=await response.json();
      tokens={accessToken:refreshed.access_token,refreshToken:refreshed.refresh_token??tokens.refreshToken,expiresAt:Date.now()+Number(refreshed.expires_in??3600)*1000};
    }
    let mode=connection.syncMode??(connection.historyId?"history":"full");
    let pageToken=connection.pageToken,startHistoryId=connection.syncStartHistoryId??connection.historyId;
    let baseline=connection.syncHistoryId;
    let page:any;
    if(mode==="history"){
      const params=new URLSearchParams({startHistoryId:startHistoryId!,historyTypes:"messageAdded",maxResults:"10"});
      if(pageToken)params.set("pageToken",pageToken);
      try{page=await google(`${API}/history?${params}`,tokens.accessToken);}catch(error){
        if(!(error instanceof GmailError)||error.status!==404)throw error;
        mode="full";pageToken=undefined;startHistoryId=undefined;baseline=undefined;
      }
    }
    if(mode==="full"){
      if(!baseline)baseline=(await google(`${API}/profile`,tokens.accessToken)).historyId;
      const params=new URLSearchParams({q:`(${connection.query})${connection.initialSync?" newer_than:30d":""}`,maxResults:"10"});
      if(pageToken)params.set("pageToken",pageToken);
      page=await google(`${API}/messages?${params}`,tokens.accessToken);
    }
    const ids:string[]=mode==="full"?(page.messages??[]).map((item:any)=>item.id):[...new Set<string>((page.history??[]).flatMap((entry:any)=>(entry.messagesAdded??[]).map((item:any)=>item.message.id)))];
    const processed=new Set<string>();
    for(let offset=0;offset<ids.length;offset+=100)
      for(const id of await ctx.runQuery(internal.gmailData.processedMessages,{connectionId,messageIds:ids.slice(offset,offset+100)}))processed.add(id);
    for(const messageId of ids){
      if(processed.has(messageId))continue;
      let message:any;
      try{message=await google(`${API}/messages/${encodeURIComponent(messageId)}?format=full`,tokens.accessToken);}catch(error){if(error instanceof GmailError&&error.status===404)continue;throw error;}
      const orderNumber=inventoryOrderNumber(message.payload);
      if(orderNumber){
        let order,parseError;
        try{
          const part=orderHtmlPart(message.payload);
          if(!part)throw new InventoryOrderError("El correo del pedido no contiene el detalle HTML esperado.");
          if(!Number.isSafeInteger(part.size)||part.size<=0||part.size>MAX_ORDER_BYTES)throw new InventoryOrderError("El contenido del pedido está vacío o supera 1 MB.");
          const body=part.data?part:part.attachmentId?await google(`${API}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(part.attachmentId)}`,tokens.accessToken):{};
          order=parseInventoryOrder(decodeOrderBody(part,body.data),orderNumber);
        }catch(error){
          if(!(error instanceof InventoryOrderError))throw error;
          parseError=error.message;
        }
        await ctx.runMutation(internal.inventoryPurchases.receive,{connectionId,lease,messageId,orderNumber,order,error:parseError});
      }
      const invoiceNumber=dispapelesInvoiceNumber(message.payload);
      if(invoiceNumber){
        const {start,end}=dispapelesPeriod();
        const receivedAt=Number(message.internalDate);
        if(!Number.isFinite(receivedAt)||receivedAt<start||receivedAt>=end)continue;
        let order,parseError;
        try{
          const parts=dispapelesZipParts(message.payload);
          if(parts.length!==1)throw new InventoryOrderError("La factura debe contener un único archivo ZIP.");
          const part=parts[0];
          if(!Number.isSafeInteger(part.size)||part.size<=0||part.size>MAX_INVOICE_BYTES)throw new InventoryOrderError("El ZIP está vacío o supera 10 MB.");
          const body=part.data?part:part.attachmentId?await google(`${API}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(part.attachmentId)}`,tokens.accessToken):{};
          order={...await parseDispapelesInvoice(decodeInvoiceAttachment(part,body.data),invoiceNumber),source:'dispapeles' as const};
        }catch(error){
          if(!(error instanceof InventoryOrderError))throw error;
          parseError=error.message;
        }
        await ctx.runMutation(internal.inventoryPurchases.receive,{connectionId,lease,messageId,orderNumber:invoiceNumber,order,error:parseError,source:'dispapeles'});
      }
    }
    const complete=!page.nextPageToken;
    const historyId=mode==="full"?baseline:page.historyId;
    if(!historyId)throw new Error("Gmail no devolvió un punto de sincronización válido.");
    const saved=await ctx.runMutation(internal.gmailData.checkpoint,{connectionId,lease,patch:{encryptedTokens:encryptTokens(tokens,settings.key),...(complete?{historyId}:{}),syncMode:mode,syncStartHistoryId:startHistoryId,syncHistoryId:baseline,pageToken:page.nextPageToken,complete}});
    if(saved&&!complete)await ctx.scheduler.runAfter(ids.every(id=>processed.has(id))?1000:10000,internal.gmailActions.syncMailbox,{connectionId});
  }catch(error){
    const reconnect=error instanceof GmailError&&error.reconnect;
    const message=error instanceof GmailError?error.message:"No se pudo completar la sincronización. Comprueba la configuración de Gmail.";
    const attempts=await ctx.runMutation(internal.gmailData.fail,{connectionId,lease,message,reconnect});
    if(attempts>0&&attempts<=3&&!reconnect)await ctx.scheduler.runAfter(Math.min(15*60*1000,30000*2**attempts),internal.gmailActions.syncMailbox,{connectionId});
  }
}});
