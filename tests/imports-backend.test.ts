import {readFile} from 'node:fs/promises';
import {afterEach,beforeEach,expect,test,vi} from 'vitest';
import {createAuthBackend,sessionIdentity} from './auth-helpers';
import {api,internal} from '../convex/_generated/api';

const storage=vi.hoisted(()=>new Map<string,Uint8Array>());
const start=vi.hoisted(()=>vi.fn(async()=> 'workflow-test'));
vi.mock('../convex/workflows',()=>({workflow:{start}}));
vi.mock('../convex/aws',async(importOriginal)=>({...await importOriginal<typeof import('../convex/aws')>(),readObject:async(key:string)=>{
  const data=storage.get(key);if(!data)throw Error('Missing object');return Buffer.from(data);
},putObject:async(key:string,data:Uint8Array)=>{storage.set(key,Buffer.from(data));return {versionId:'test-version'};}}));
const email='owner@example.test',password='A protected test password 483!';
beforeEach(()=>{vi.useFakeTimers({toFake:["Date","setTimeout","clearTimeout"]});vi.setSystemTime(new Date('2026-12-04T15:00:00Z'));vi.stubEnv('AUTH_ALLOWED_EMAILS',email+',other@example.test');vi.stubEnv('CONVEX_CLOUD_URL','https://test.convex.cloud');storage.clear();start.mockClear();});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();});
async function setup(){
  const t=createAuthBackend();
  await t.mutation(internal.users.provisionOwner,{email,password});
  const result=await t.mutation(api.auth.signInWithUsernamePassword,{username:email,password});
  if(result.status!=='complete')throw Error('Authentication failed');
  const user=t.withIdentity(sessionIdentity(result.tokens));
  const businessId=await user.mutation(api.businesses.create,{name:'Prueba'});
  return {t,user,businessId};
}

test('queues simultaneous reports per business and duplicate exports do not duplicate sales',async()=>{
  vi.stubEnv('S3_PREFIX','dev');
  const {t,user,businessId}=await setup();
  const bytes=await readFile(new URL('../data/transacciones-source.xlsx',import.meta.url));
  const {default:ExcelJS}=await import('exceljs');
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(bytes as any);
  const sheet=workbook.getWorksheet('Transacciones')!;
  for(let row=2;row<=sheet.rowCount;row++){const cell=sheet.getCell(`F${row}`);if(cell.value)cell.value='NEW-'+String(cell.value);}
  const secondBytes=Buffer.from(await workbook.xlsx.writeBuffer());
  storage.set('file1',bytes);storage.set('file2',secondBytes);storage.set('file3',bytes);
  const first=await t.mutation(internal.imports.reserve,{businessId,filename:'one.xlsx',size:bytes.length,objectKey:'file1',source:'upload'});
  const second=await t.mutation(internal.imports.reserve,{businessId,filename:'two.xlsx',size:bytes.length,objectKey:'file2',source:'upload'});
  await t.mutation(internal.imports.received,{importId:first,objectKey:'file1'});
  await t.mutation(internal.imports.received,{importId:second,objectKey:'file2'});
  await t.mutation(internal.imports.dispatch,{businessId});
  await t.mutation(internal.imports.dispatch,{businessId});
  expect(start).toHaveBeenCalledTimes(1);
  await expect(t.action(internal.processor.prepare,{importId:second})).rejects.toThrow('turno');
  await t.action(internal.processor.prepare,{importId:first});
  expect((await t.query(internal.imports.get,{importId:first}))?.snapshotKey).toBe(`dev/snapshots/${businessId}/${first}.json`);
  await expect(t.mutation(internal.imports.publish,{importId:first})).rejects.toThrow('incompleta');
  await t.action(internal.processor.stage,{importId:first});
  await t.action(internal.processor.stage,{importId:first});
  await t.mutation(internal.imports.publish,{importId:first});
  await t.mutation(internal.imports.dispatch,{businessId});
  expect(start).toHaveBeenCalledTimes(2);
  await t.action(internal.processor.prepare,{importId:second});
  await t.action(internal.processor.stage,{importId:second});
  await t.mutation(internal.imports.publish,{importId:second});
  const third=await t.mutation(internal.imports.reserve,{businessId,filename:'duplicate.xlsx',size:bytes.length,objectKey:'file3',source:'upload'});
  await t.mutation(internal.imports.received,{importId:third,objectKey:'file3'});
  await t.mutation(internal.imports.dispatch,{businessId});
  await t.action(internal.processor.prepare,{importId:third});
  await t.action(internal.processor.stage,{importId:third});
  await t.mutation(internal.imports.publish,{importId:third});
  const result=await user.query(api.analytics.dashboard,{businessId,from:'2026-11-01',to:'2026-11-30',scope:'all'});
  expect(result.invoiceCount).toBe(994);
  expect(result.totals.quantity).toBe(2228);
  expect(result.totals.gross).toBe('23450093867200');
  expect(result.products).toHaveLength(43);
  expect((await user.query(api.businesses.current,{}))?.revision).toBe(3);
  await t.mutation(internal.cleanup.generation,{generation:first});
  expect((await user.query(api.analytics.dashboard,{businessId,from:'2026-11-01',to:'2026-11-30',scope:'all'})).totals.gross).toBe(result.totals.gross);
});

test('business data and invoice detail cannot be accessed by another signed-in owner',async()=>{
  const {t,businessId}=await setup();
  await t.mutation(internal.users.provisionOwner,{email:'other@example.test',password});
  const result=await t.mutation(api.auth.signInWithUsernamePassword,{username:'other@example.test',password});
  if(result.status!=='complete')throw Error('Authentication failed');
  const other=t.withIdentity(sessionIdentity(result.tokens));
  await expect(other.query(api.imports.list,{businessId})).rejects.toThrow('no autorizado');
  await expect(other.query(api.analytics.dashboard,{businessId,from:'2026-11-01',to:'2026-11-30'})).rejects.toThrow('no autorizado');
  await expect(t.query(api.imports.list,{businessId})).rejects.toThrow('no autorizado');
});

test('summary comparison coverage distinguishes observed filtered dates from confirmed empty dates',async()=>{
  const {t,user,businessId}=await setup();
  await t.run(async ctx=>{
    const generation=await ctx.db.insert('imports',{businessId,filename:'comparison.xlsx',size:1,objectKey:'comparison',source:'upload',status:'published',createdAt:Date.now()});
    await ctx.db.patch(businessId,{activeImportId:generation,revision:3});
    await ctx.db.insert('invoiceSummaries',{businessId,generation,key:'one',day:'2026-11-01',data:{day:'2026-11-01',hour:'12',warehouse:'Other',payment:'Cash',internal:false,gross:'1000000'}});
    await ctx.db.insert('vendtyCoverage',{businessId,ranges:[{from:'2026-11-02',to:'2026-11-02'}],updatedAt:Date.now()});
  });
  const args={businessId,from:'2026-11-01',to:'2026-11-03',warehouse:'Local'};
  const result=await user.query(api.analytics.dashboard,{...args,includeCoverage:true});
  expect(result.count).toBe(0);
  expect(result.observedDays).toEqual(['2026-11-01']);
  expect(result.confirmedRanges).toEqual([{from:'2026-11-02',to:'2026-11-02'}]);
  expect(result.revision).toBe(3);
  expect((await user.query(api.analytics.dashboard,args)).observedDays).toBeUndefined();
  await expect(t.query(api.analytics.dashboard,{...args,includeCoverage:true})).rejects.toThrow();
});

test('wrapped conflict errors remain reviewable and stale revisions cannot publish',async()=>{
  const {t,businessId}=await setup();
  const importId=await t.mutation(internal.imports.reserve,{businessId,filename:'one.xlsx',size:50,objectKey:'key',source:'upload'});
  await t.run(async ctx=>{await ctx.db.patch(importId,{status:'processing',baseRevision:0,snapshotKey:'snapshot',stagedInvoices:1,expectedInvoices:1,stagedFacts:1,expectedFacts:1});await ctx.db.patch(businessId,{revision:1,processingImportId:importId});});
  await expect(t.mutation(internal.imports.publish,{importId})).rejects.toThrow('cambiaron');
  await t.mutation(internal.imports.fail,{importId,message:'Uncaught Error: CONFLICT: Invoice changed'});
  expect(await t.query(internal.imports.get,{importId})).toMatchObject({status:'conflict',error:'CONFLICT: Invoice changed'});
  expect((await t.run(ctx=>ctx.db.get(businessId)))?.processingImportId).toBeUndefined();
});
