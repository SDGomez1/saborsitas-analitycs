import { generateKeyPairSync } from 'node:crypto';
import { CopyObjectCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { copySnapshotForDelivery, readSnapshot, signedObjectUrl, snapshotDeliveryKey } from '../convex/aws';

const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
const key='prod/snapshots/business/import.json',version='original/version+1=';
const fetchMock=vi.fn();
let send:any;
beforeEach(()=>{
  for(const [name,value]of Object.entries({S3_PREFIX:'prod',S3_BUCKET:'private-bucket',AWS_REGION:'us-east-1',AWS_ACCESS_KEY_ID:'test',AWS_SECRET_ACCESS_KEY:'test',CLOUDFRONT_DOMAIN:'reports.cloudfront.net',CLOUDFRONT_KEY_PAIR_ID:'signing-key',CLOUDFRONT_PRIVATE_KEY:privateKey}))vi.stubEnv(name,value);
  vi.stubGlobal('fetch',fetchMock);fetchMock.mockReset();
  send=vi.spyOn(S3Client.prototype,'send').mockResolvedValue({} as never);
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();});
function response(body:any='snapshot',headers:Record<string,string>={}){return new Response(body,{headers:{'x-amz-meta-snapshot-version':version,...headers}});}
function original(){send.mockResolvedValue({ContentLength:8,Body:{transformToByteArray:async()=>Buffer.from('original')}});}

test('delivery keys isolate exact canonical versions and businesses without query parameters',()=>{
  const delivery=snapshotDeliveryKey(key,version);
  expect(delivery).toMatch(/^prod\/raw\/business\/import\/snapshot-[a-f0-9]{64}\.json$/);
  expect(snapshotDeliveryKey(key,version+'2')).not.toBe(delivery);
  expect(snapshotDeliveryKey(key.replace('/business/','/other/'),version)).not.toBe(delivery);
  const url=new URL(signedObjectUrl(delivery));
  expect(url.pathname).toBe('/'+delivery);
  expect([...url.searchParams.keys()].sort()).toEqual(['Expires','Key-Pair-Id','Signature']);
  for(const invalid of ['dev/snapshots/business/import.json','prod/raw/business/import.json','prod/snapshots/business/../import.json','prod/snapshots/business/.json','prod/snapshots/business/import.json/extra'])expect(()=>snapshotDeliveryKey(invalid,version)).toThrow();
  for(const invalid of ['', 'null'])expect(()=>snapshotDeliveryKey(key,invalid)).toThrow();
});

test('delivery copies use the exact S3 version and existing raw permissions',async()=>{
  await copySnapshotForDelivery(key,version);
  const command=send.mock.calls[0][0];
  expect(command).toBeInstanceOf(CopyObjectCommand);
  expect(command.input).toMatchObject({Bucket:'private-bucket',Key:snapshotDeliveryKey(key,version),CopySource:'private-bucket/'+key+'?versionId='+encodeURIComponent(version),MetadataDirective:'REPLACE',Metadata:{'snapshot-version':version},CacheControl:'max-age=31536000, immutable',ContentType:'application/json',ServerSideEncryption:'AES256'});
});

test('CloudFront serves the validated copy without reading S3',async()=>{
  fetchMock.mockResolvedValue(response('snapshot',{'x-amz-version-id':'delivery-copy-version'}));
  expect((await readSnapshot(key,version)).toString()).toBe('snapshot');
  expect(send).not.toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('https://reports.cloudfront.net/prod/raw/business/import/snapshot-'),expect.objectContaining({redirect:'error',signal:expect.any(AbortSignal)}));
});

test.each([403,404,429,500,503])('HTTP %s preserves access to the canonical exact version',async(status)=>{
  fetchMock.mockResolvedValue(new Response('unavailable',{status}));original();
  expect((await readSnapshot(key,version)).toString()).toBe('original');
  const command=send.mock.calls[0][0];
  expect(command).toBeInstanceOf(GetObjectCommand);
  expect(command.input).toMatchObject({Key:key,VersionId:version});
});

test('missing CloudFront configuration preserves old reports without duplicating storage',async()=>{
  vi.stubEnv('CLOUDFRONT_PRIVATE_KEY','');original();
  await copySnapshotForDelivery(key,version);
  expect(send).not.toHaveBeenCalled();
  expect((await readSnapshot(key,version)).toString()).toBe('original');
  expect(fetchMock).not.toHaveBeenCalled();
});

test('network and interrupted body errors fall back without exposing signed URLs',async()=>{
  original();fetchMock.mockRejectedValueOnce(new Error('secret signed URL'));
  expect((await readSnapshot(key,version)).toString()).toBe('original');
  fetchMock.mockResolvedValueOnce(response(new ReadableStream({start(controller){controller.error(new Error('secret signed URL'));}})));
  expect((await readSnapshot(key,version)).toString()).toBe('original');
});

test('wrong versions and partial responses fail closed without S3 fallback',async()=>{
  fetchMock.mockResolvedValueOnce(response('wrong',{'x-amz-meta-snapshot-version':'another-version'}));
  await expect(readSnapshot(key,version)).rejects.toThrow('revisión solicitada');
  fetchMock.mockResolvedValueOnce(new Response('partial',{status:206,headers:{'x-amz-meta-snapshot-version':version}}));
  await expect(readSnapshot(key,version)).rejects.toThrow('revisión solicitada');
  expect(send).not.toHaveBeenCalled();
});

test('declared and decoded streaming limits reject oversized or empty copies',async()=>{
  fetchMock.mockResolvedValueOnce(response('abc',{'content-length':'1000'}));
  await expect(readSnapshot(key,version,5)).rejects.toThrow('tamaño admitido');
  const cancel=vi.fn();let step=0;
  fetchMock.mockResolvedValueOnce(response(new ReadableStream({pull(controller){controller.enqueue(new Uint8Array([1,2,3]));if(++step===3)controller.close();},cancel}),{'content-length':'2','content-encoding':'gzip'}));
  await expect(readSnapshot(key,version,5)).rejects.toThrow('tamaño admitido');
  expect(cancel).toHaveBeenCalled();
  fetchMock.mockResolvedValueOnce(response(''));
  await expect(readSnapshot(key,version)).rejects.toThrow('tamaño admitido');
  expect(send).not.toHaveBeenCalled();
});

test('raw Excel downloads retain their original signed URL path',()=>{
  const url=new URL(signedObjectUrl('prod/raw/business/import/report.xlsx'));
  expect(url.pathname).toBe('/prod/raw/business/import/report.xlsx');
  expect(url.searchParams.has('versionId')).toBe(false);
});
