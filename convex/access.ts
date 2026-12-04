import {getAuthUserId} from '@convex-dev/auth/server';
import {ConvexError} from 'convex/values';
import type {QueryCtx,MutationCtx} from './_generated/server';
import type {Id} from './_generated/dataModel';

export async function requireUser(ctx:QueryCtx|MutationCtx){
  const id=await getAuthUserId(ctx);
  const user=id?await ctx.db.get(id):null;
  const allowed=(process.env.AUTH_ALLOWED_EMAILS??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  if(!user||!allowed.includes(user.email.toLowerCase()))throw new ConvexError('Acceso no autorizado');
  return user;
}
export async function requireBusiness(ctx:QueryCtx|MutationCtx,businessId:Id<'businesses'>){
  const user=await requireUser(ctx);
  const business=await ctx.db.get(businessId);
  if(!business||business.ownerId!==user._id)throw new ConvexError('Negocio no autorizado');
  return business;
}
