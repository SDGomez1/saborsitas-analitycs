import {v,ConvexError} from 'convex/values';
import {DEFAULT_MIN_PASSWORD_LENGTH} from '@convex-dev/auth/methods/username-password';
import {internalMutation} from './_generated/server';
import {components} from './_generated/api';
import type {Id} from './_generated/dataModel';

const method=v.object({name:v.literal('usernamePassword'),profile:v.object({})});
function normalizedEmail(value:string){
  const email=value.trim().toLowerCase().normalize('NFC');
  if(email.length>100||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new ConvexError('Correo inválido');
  return email;
}
function allowed(email:string){
  const emails=(process.env.AUTH_ALLOWED_EMAILS??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  if(!emails.includes(email))throw new ConvexError('Esta cuenta no tiene acceso');
}
export const createUser=internalMutation({args:{method},returns:v.id('users'),handler:async()=>{
  throw new ConvexError('El registro público está deshabilitado');
}});
export const onSignIn=internalMutation({args:{method,userId:v.id('users')},returns:v.null(),handler:async(ctx,{userId})=>{
  const user=await ctx.db.get(userId);
  if(!user)throw new ConvexError('Credenciales inválidas');
  allowed(normalizedEmail(user.email));
  return null;
}});
export const provisionOwner=internalMutation({args:{email:v.string(),password:v.string(),name:v.optional(v.string())},returns:v.id('users'),handler:async(ctx,args)=>{
  const email=normalizedEmail(args.email);
  allowed(email);
  const existing=await ctx.runQuery(components.authUsername.public.getUserIdByUsername,{username:email});
  if(existing)throw new ConvexError('La cuenta ya existe; usa el restablecimiento administrativo');
  const userId=await ctx.db.insert('users',{email,...(args.name?.trim()?{name:args.name.trim()}: {})});
  const usernameResult=await ctx.runMutation(components.authUsername.public.setUsername,{userId,username:email});
  if(!usernameResult.success)throw new ConvexError('No se pudo asignar el correo de acceso');
  const passwordResult=await ctx.runMutation(components.authPassword.public._internal_dangerous_setPassword,{userId,password:args.password,minimumLength:DEFAULT_MIN_PASSWORD_LENGTH});
  if(!passwordResult.success)throw new ConvexError(passwordResult.userError.error);
  await ctx.runMutation(components.auth.public.markUserIdCreated,{userId});
  return userId;
}});
export const resetPassword=internalMutation({args:{email:v.string(),password:v.string()},returns:v.null(),handler:async(ctx,args)=>{
  const email=normalizedEmail(args.email);
  allowed(email);
  const id=await ctx.runQuery(components.authUsername.public.getUserIdByUsername,{username:email});
  if(!id)throw new ConvexError('No existe la cuenta');
  const userId=id as Id<'users'>;
  const user=await ctx.db.get(userId);
  if(!user||normalizedEmail(user.email)!==email)throw new ConvexError('La cuenta no coincide');
  const result=await ctx.runMutation(components.authPassword.public._internal_dangerous_setPassword,{userId,password:args.password,minimumLength:DEFAULT_MIN_PASSWORD_LENGTH});
  if(!result.success)throw new ConvexError(result.userError.error);
  const sessions=await ctx.runQuery(components.auth.public.listSessions,{userId});
  await ctx.runMutation(components.auth.public.revokeSessions,{sessionIds:sessions.map(session=>session.sessionId)});
  return null;
}});
