import {afterEach,beforeEach,expect,test,vi} from 'vitest';
import {createAuthBackend,sessionIdentity} from './auth-helpers';
import {api,internal} from '../convex/_generated/api';

const email='owner@example.test';

beforeEach(()=>{vi.stubEnv('AUTH_ALLOWED_EMAILS',email);vi.stubEnv('CONVEX_CLOUD_URL','https://test.convex.cloud');});
afterEach(()=>vi.unstubAllEnvs());

async function setup(){
  const t=createAuthBackend();
  const password='A secure test sentence 482!';
  const userId=await t.mutation(internal.users.provisionOwner,{email,password});
  const signedIn=await t.mutation(api.auth.signInWithUsernamePassword,{username:email,password});
  if(signedIn.status!=='complete')throw Error('Sign-in failed');
  const owner=t.withIdentity(sessionIdentity(signedIn.tokens));
  const businessId=await owner.mutation(api.businesses.create,{name:'Test business'});
  return {t,owner,userId,businessId};
}

test('disconnect fences an OAuth callback already exchanging its consumed state',async()=>{
  const {t,owner,userId,businessId}=await setup();
  await owner.mutation(internal.gmailData.createState,{businessId,state:'consumed-before-disconnect'});
  const authorization=await t.mutation(internal.gmailData.consumeState,{state:'consumed-before-disconnect'});
  expect(authorization.epoch).toBe(0);
  await owner.mutation(api.gmail.disconnect,{businessId});
  await expect(t.mutation(internal.gmailData.saveConnection,{...authorization,email,encryptedTokens:'encrypted'})).rejects.toThrow('cancelada');
  expect(await owner.query(api.gmail.status,{businessId})).toBeNull();
  await owner.mutation(internal.gmailData.createState,{businessId,state:'new-after-disconnect'});
  const renewed=await t.mutation(internal.gmailData.consumeState,{state:'new-after-disconnect'});
  expect(renewed).toMatchObject({businessId,userId,epoch:1});
  await t.mutation(internal.gmailData.saveConnection,{...renewed,email,encryptedTokens:'new-encrypted'});
  expect(await owner.query(api.gmail.status,{businessId})).toMatchObject({email,status:'connected'});
  await expect(t.mutation(internal.gmailData.consumeState,{state:'new-after-disconnect'})).rejects.toThrow('expiró');
});

test('disconnect removes pending states and blocks a previously claimed ingestion lease',async()=>{
  const {t,owner,userId,businessId}=await setup();
  const connectionId=await t.mutation(internal.gmailData.saveConnection,{businessId,userId,epoch:0,email,encryptedTokens:'encrypted'});
  await owner.mutation(internal.gmailData.createState,{businessId,state:'still-pending'});
  await t.mutation(internal.gmailData.claim,{connectionId,lease:'in-flight'});
  const importId=await t.mutation(internal.imports.reserve,{businessId,filename:'report.xlsx',size:20,objectKey:`incoming/${businessId}/test.xlsx`,source:'gmail',deliveryKey:'gmail:test:1',connectionId,lease:'in-flight'});
  await owner.mutation(api.gmail.disconnect,{businessId});
  await expect(t.mutation(internal.gmailData.consumeState,{state:'still-pending'})).rejects.toThrow('expiró');
  await expect(t.mutation(internal.imports.received,{importId,objectKey:`raw/${businessId}/${importId}/hash.xlsx`,versionId:'version-1',connectionId,lease:'in-flight'})).rejects.toThrow();
  await expect(t.mutation(internal.imports.reserve,{businessId,filename:'later.xlsx',size:20,objectKey:`incoming/${businessId}/later.xlsx`,source:'gmail',deliveryKey:'gmail:test:2',connectionId,lease:'in-flight'})).rejects.toThrow();
  expect(await t.query(internal.imports.get,{importId})).toMatchObject({status:'uploading'});
  expect(await t.mutation(internal.gmailData.checkpoint,{connectionId,lease:'in-flight',patch:{complete:true,historyId:'123'}})).toBe(false);
  expect(await t.mutation(internal.gmailData.fail,{connectionId,lease:'in-flight',message:'failure',reconnect:false})).toBe(0);
});

test('expired sync leases cannot advance the cursor or enqueue downloaded files',async()=>{
  const {t,userId,businessId}=await setup();
  const connectionId=await t.mutation(internal.gmailData.saveConnection,{businessId,userId,epoch:0,email,encryptedTokens:'encrypted'});
  await t.mutation(internal.gmailData.claim,{connectionId,lease:'expired'});
  const importId=await t.mutation(internal.imports.reserve,{businessId,filename:'report.xlsx',size:20,objectKey:`incoming/${businessId}/test.xlsx`,source:'gmail',connectionId,lease:'expired'});
  await t.run(ctx=>ctx.db.patch(connectionId,{syncLeaseUntil:Date.now()-1}));
  expect(await t.mutation(internal.gmailData.checkpoint,{connectionId,lease:'expired',patch:{complete:true,historyId:'123'}})).toBe(false);
  await expect(t.mutation(internal.imports.received,{importId,objectKey:`raw/${businessId}/${importId}/hash.xlsx`,versionId:'version-1',connectionId,lease:'expired'})).rejects.toThrow();
  expect((await t.query(internal.gmailData.connection,{connectionId}))?.historyId).toBeUndefined();
});
