import {afterEach,beforeEach,describe,expect,test,vi} from 'vitest';
import {createAuthBackend,sessionIdentity} from './auth-helpers';
import {api,internal} from '../convex/_generated/api';

const email='owner@example.test';
const password='A secure test sentence 482!';
const backend=createAuthBackend;

beforeEach(()=>{vi.stubEnv('AUTH_ALLOWED_EMAILS',email);vi.stubEnv('CONVEX_CLOUD_URL','https://test.convex.cloud');});
afterEach(()=>{vi.unstubAllEnvs();});

describe('administrator provisioned password authentication',()=>{
  test('creates only allowlisted accounts and prevents duplicate owner claims',async()=>{
    const t=backend();
    await expect(t.mutation(internal.users.provisionOwner,{email:'stranger@example.test',password})).rejects.toThrow('no tiene acceso');
    await expect(t.mutation(internal.users.createUser,{method:{name:'usernamePassword',profile:{}}})).rejects.toThrow('registro público');
    const userId=await t.mutation(internal.users.provisionOwner,{email:' OWNER@EXAMPLE.TEST ',password});
    expect(await t.run(ctx=>ctx.db.get(userId))).toMatchObject({email});
    await expect(t.mutation(internal.users.provisionOwner,{email,password})).rejects.toThrow('ya existe');
    expect(await t.run(ctx=>ctx.db.query('users').collect())).toHaveLength(1);
    const exported=await import('../convex/auth');
    expect(exported).not.toHaveProperty('signUpWithUsernamePassword');
  });

  test('signs in with email/password and rejects wrong passwords and removed access',async()=>{
    const t=backend();
    await t.mutation(internal.users.provisionOwner,{email,password});
    const wrong=await t.mutation(api.auth.signInWithUsernamePassword,{username:email,password:'Incorrect password 987!'});
    expect(wrong).toMatchObject({status:'error',userError:{error:'INVALID_CREDENTIALS'}});
    const signedIn=await t.mutation(api.auth.signInWithUsernamePassword,{username:email.toUpperCase(),password});
    expect(signedIn.status).toBe('complete');
    if(signedIn.status!=='complete')throw Error('Sign-in failed');
    expect(await t.withIdentity(sessionIdentity(signedIn.tokens)).query(api.auth.isAuthenticated,{})).toBe(true);
    vi.stubEnv('AUTH_ALLOWED_EMAILS','');
    await expect(t.mutation(api.auth.signInWithUsernamePassword,{username:email,password})).rejects.toThrow('no tiene acceso');
  });

  test('administrative reset revokes sessions and replaces the password',async()=>{
    const t=backend();
    await t.mutation(internal.users.provisionOwner,{email,password});
    const signedIn=await t.mutation(api.auth.signInWithUsernamePassword,{username:email,password});
    if(signedIn.status!=='complete')throw Error('Sign-in failed');
    const authenticated=t.withIdentity(sessionIdentity(signedIn.tokens));
    const replacement='Another secure sentence 293!';
    await t.mutation(internal.users.resetPassword,{email,password:replacement});
    expect(await authenticated.query(api.auth.isAuthenticated,{})).toBe(false);
    expect(await t.mutation(api.auth.signInWithUsernamePassword,{username:email,password})).toMatchObject({status:'error'});
    expect(await t.mutation(api.auth.signInWithUsernamePassword,{username:email,password:replacement})).toMatchObject({status:'complete'});
  });

  test('password changes require the current password and rejected creation rolls back',async()=>{
    const t=backend();
    await expect(t.mutation(internal.users.provisionOwner,{email,password:'short'})).rejects.toThrow('PASSWORD_TOO_SHORT');
    expect(await t.run(ctx=>ctx.db.query('users').collect())).toHaveLength(0);
    await t.mutation(internal.users.provisionOwner,{email,password});
    const signedIn=await t.mutation(api.auth.signInWithUsernamePassword,{username:email,password});
    if(signedIn.status!=='complete')throw Error('Sign-in failed');
    const authenticated=t.withIdentity(sessionIdentity(signedIn.tokens));
    expect(await authenticated.mutation(api.auth.changePassword,{currentPassword:'Invalid password 812!',newPassword:'Replacement sentence 842!'})).toMatchObject({success:false,userError:{error:'INVALID_CREDENTIALS'}});
    expect(await authenticated.mutation(api.auth.changePassword,{currentPassword:password,newPassword:'Replacement sentence 842!',signOutOtherSessions:true})).toMatchObject({success:true});
  });
});
