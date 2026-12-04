import {v,ConvexError} from 'convex/values';
import {query,mutation,internalQuery} from './_generated/server';
import {requireUser,requireBusiness} from './access';

export const current=query({args:{},handler:async(ctx)=>{
  const user=await requireUser(ctx);
  return await ctx.db.query('businesses').withIndex('by_owner',q=>q.eq('ownerId',user._id)).unique();
}});
export const create=mutation({args:{name:v.string()},handler:async(ctx,{name})=>{
  const user=await requireUser(ctx);
  const existing=await ctx.db.query('businesses').withIndex('by_owner',q=>q.eq('ownerId',user._id)).unique();
  if(existing)return existing._id;
  if(!name.trim()||name.length>100)throw new ConvexError('Nombre inválido');
  return await ctx.db.insert('businesses',{name:name.trim(),timezone:'America/Bogota',ownerId:user._id,revision:0});
}});
export const authorize=internalQuery({args:{businessId:v.id('businesses')},handler:async(ctx,{businessId})=>requireBusiness(ctx,businessId)});
export const authorizeUser=internalQuery({args:{businessId:v.id('businesses'),userId:v.id('users')},handler:async(ctx,{businessId,userId})=>{
  const business=await ctx.db.get(businessId);
  const user=await ctx.db.get(userId);
  const allowed=(process.env.AUTH_ALLOWED_EMAILS??'').split(',').map(s=>s.trim().toLowerCase());
  if(!business||business.ownerId!==userId||!user||!allowed.includes(user.email.toLowerCase()))throw new ConvexError('Negocio no autorizado');
  return business;
}});
