import {v,ConvexError} from 'convex/values';
import {query,internalQuery} from './_generated/server';
import {requireUser,requireBusiness} from './access';

export const current=query({args:{},handler:async(ctx)=>{
  const user=await requireUser(ctx);
  return await ctx.db.query('businesses').withIndex('by_owner',q=>q.eq('ownerId',user._id)).unique();
}});
export const authorize=internalQuery({args:{businessId:v.id('businesses')},handler:async(ctx,{businessId})=>requireBusiness(ctx,businessId)});
export const authorizeUser=internalQuery({args:{businessId:v.id('businesses'),userId:v.id('users')},handler:async(ctx,{businessId,userId})=>{
  const business=await ctx.db.get(businessId);
  const user=await ctx.db.get(userId);
  const allowed=(process.env.AUTH_ALLOWED_EMAILS??'').split(',').map(s=>s.trim().toLowerCase());
  if(!business||business.ownerId!==userId||!user||!allowed.includes(user.email.toLowerCase()))throw new ConvexError('Negocio no autorizado');
  return business;
}});
