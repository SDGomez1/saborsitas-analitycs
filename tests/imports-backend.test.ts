import {readFile} from 'node:fs/promises';
import {afterEach,beforeEach,expect,test,vi} from 'vitest';
import {createAuthBackend,sessionIdentity} from './auth-helpers';
import {api,internal} from '../convex/_generated/api';
import {copySnapshotForDelivery} from '../convex/aws';

const storage=vi.hoisted(()=>new Map<string,Uint8Array>());
const start=vi.hoisted(()=>vi.fn(async()=> 'workflow-test'));
vi.mock('../convex/workflows',()=>({workflow:{start}}));
vi.mock('../convex/aws',async(importOriginal)=>({...await importOriginal<typeof import('../convex/aws')>(),copySnapshotForDelivery:vi.fn(async()=>{}),readObject:async(key:string)=>{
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
  expect(copySnapshotForDelivery).toHaveBeenCalledWith(`dev/snapshots/${businessId}/${first}.json`,'test-version');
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
  expect((await t.query(internal.imports.get,{importId:third}))?.reusedGeneration).toBe(second);
  await t.action(internal.processor.stage,{importId:third});
  await t.mutation(internal.imports.publish,{importId:third});
  expect(await user.query(api.businesses.current,{})).toMatchObject({activeImportId:second,latestImportId:third});
  expect(await t.run(ctx=>ctx.db.query('facts').withIndex('by_generation_day',q=>q.eq('generation',third)).collect())).toEqual([]);
  const result=await user.query(api.analytics.dashboard,{businessId,from:'2026-11-01',to:'2026-11-30',scope:'all'});
  expect(result.invoiceCount).toBe(994);
  expect(result.totals.quantity).toBe(2228);
  expect(result.totals.gross).toBe('23450093867200');
  expect(result.products).toHaveLength(43);
  expect((await user.query(api.businesses.current,{}))?.revision).toBe(3);
  await t.mutation(internal.cleanup.generation,{generation:first});
  await t.mutation(internal.cleanup.generation,{generation:second});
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
  await expect(t.query(api.analytics.reportContext,{businessId})).rejects.toThrow();
  await expect(other.query(api.analytics.reportContext,{businessId})).rejects.toThrow();
});

test('a delivery-copy failure does not block publishing the canonical report',async()=>{
  const {t,user,businessId}=await setup();
  const bytes=await readFile(new URL('../data/transacciones-source.xlsx',import.meta.url));
  storage.set('copy-failure',bytes);
  const importId=await t.mutation(internal.imports.reserve,{businessId,filename:'report.xlsx',size:bytes.length,objectKey:'copy-failure',source:'upload'});
  await t.mutation(internal.imports.received,{importId,objectKey:'copy-failure'});
  await t.mutation(internal.imports.dispatch,{businessId});
  vi.mocked(copySnapshotForDelivery).mockRejectedValueOnce(new Error('S3 copy unavailable'));
  await t.action(internal.processor.prepare,{importId});
  await t.action(internal.processor.stage,{importId});
  await t.mutation(internal.imports.publish,{importId});
  expect((await user.query(api.analytics.dashboard,{businessId,from:'2026-11-01',to:'2026-11-30'})).invoiceCount).toBe(497);
});

test('repeated exact imports retain details and inventory, while changed source rows stage a new generation',async()=>{
  const {t,user,businessId}=await setup();
  const bytes=await readFile(new URL('../data/transacciones-source.xlsx',import.meta.url));
  storage.set('original',bytes);
  async function prepare(){
    const importId=await t.mutation(internal.imports.reserve,{businessId,filename:'original.xlsx',size:bytes.length,objectKey:'original',source:'upload'});
    await t.mutation(internal.imports.received,{importId,objectKey:'original'});
    await t.mutation(internal.imports.dispatch,{businessId});
    await t.action(internal.processor.prepare,{importId});
    return importId;
  }
  async function publish(importId:any){
    await t.action(internal.processor.stage,{importId});
    await t.mutation(internal.imports.publish,{importId});
  }
  const first=await prepare();await publish(first);
  const filters={businessId,from:'2026-11-01',to:'2026-11-30'};
  const invoices=await user.query(api.analytics.invoices,filters);
  const invoiceId=invoices.page[0]._id;
  const detail=await user.query(api.analytics.invoice,{businessId,invoiceId});
  expect(detail?.lines.length).toBeGreaterThan(0);
  await t.run(ctx=>ctx.db.insert('inventorySettings',{businessId,warehouse:detail!.summary.warehouse,targetDays:14,enabled:false}));
  const inventory=await user.query(api.inventory.dashboard,{businessId,refresh:0});
  const opening=await user.query(api.inventory.openingPreview,{businessId});
  expect(inventory.catalog.length).toBeGreaterThan(0);
  for(let n=0;n<2;n++){
    vi.setSystemTime(Date.now()+60000);
    const next=await prepare();
    expect((await t.query(internal.imports.get,{importId:next}))?.reusedGeneration).toBe(first);
    await publish(next);
    await t.mutation(internal.cleanup.generation,{generation:first});
    expect(await user.query(api.analytics.invoice,{businessId,invoiceId})).toEqual(detail);
    expect((await user.query(api.inventory.dashboard,{businessId,refresh:0})).catalog).toEqual(inventory.catalog);
    expect(await user.query(api.inventory.openingPreview,{businessId})).toEqual(opening);
    const context=await user.query(api.analytics.reportContext,{businessId});
    expect(context.metadata.freshness.salesImportCreatedAt).toBe(Date.now());
    expect(context.snapshotReady).toBe(true);
    const rows=await t.run(async ctx=>Promise.all(['invoiceSummaries','invoiceLines','facts'].map(table=>ctx.db.query(table as any).collect())));
    expect(rows.flat().every(row=>row.generation===first)).toBe(true);
  }
  const current=await user.query(api.businesses.current,{});
  const snapshot=JSON.parse(Buffer.from(storage.get(current!.snapshotKey!)!).toString());
  snapshot.invoices[0].lines[0].sourceRow+=100;
  storage.set(current!.snapshotKey!,Buffer.from(JSON.stringify(snapshot)));
  const changed=await prepare();
  expect((await t.query(internal.imports.get,{importId:changed}))?.reusedGeneration).toBeUndefined();
  await expect(t.mutation(internal.imports.publish,{importId:changed})).rejects.toThrow('incompleta');
  await publish(changed);
  expect(await user.query(api.businesses.current,{})).toMatchObject({activeImportId:changed,latestImportId:changed,revision:4});
  expect(await user.query(api.analytics.invoice,{businessId,invoiceId})).toBeNull();
  await t.mutation(internal.cleanup.generation,{generation:first});
  expect((await user.query(api.analytics.dashboard,filters)).invoiceCount).toBe(497);
});

test('failed reuse can be retried and publication rejects a foreign generation',async()=>{
  const {t,user,businessId}=await setup();
  const bytes=await readFile(new URL('../data/transacciones-source.xlsx',import.meta.url));
  storage.set('retry',bytes);
  const first=await t.mutation(internal.imports.reserve,{businessId,filename:'first.xlsx',size:bytes.length,objectKey:'retry',source:'upload'});
  await t.mutation(internal.imports.received,{importId:first,objectKey:'retry'});
  await t.mutation(internal.imports.dispatch,{businessId});
  await t.action(internal.processor.prepare,{importId:first});
  await t.action(internal.processor.stage,{importId:first});
  await t.mutation(internal.imports.publish,{importId:first});
  const next=await t.mutation(internal.imports.reserve,{businessId,filename:'next.xlsx',size:bytes.length,objectKey:'retry',source:'upload'});
  await t.mutation(internal.imports.received,{importId:next,objectKey:'retry'});
  await t.mutation(internal.imports.dispatch,{businessId});
  await t.action(internal.processor.prepare,{importId:next});
  expect((await t.query(internal.imports.get,{importId:next}))?.reusedGeneration).toBe(first);
  await t.mutation(internal.imports.fail,{importId:next,message:'Transient failure'});
  await t.mutation(internal.cleanup.generation,{generation:next});
  await user.mutation(api.imports.retry,{importId:next});
  expect((await t.query(internal.imports.get,{importId:next}))?.reusedGeneration).toBeUndefined();
  await t.mutation(internal.cleanup.staging,{generation:next});
  await t.mutation(internal.imports.dispatch,{businessId});
  await t.action(internal.processor.prepare,{importId:next});
  const foreign=await t.run(async ctx=>{
    const ownerId=await ctx.db.insert('users',{email:'foreign@example.test'});
    const otherBusiness=await ctx.db.insert('businesses',{ownerId,name:'Other',timezone:'America/Bogota',revision:0});
    return ctx.db.insert('imports',{businessId:otherBusiness,filename:'foreign',size:1,objectKey:'foreign',source:'upload',status:'published',createdAt:Date.now()});
  });
  await t.run(ctx=>ctx.db.patch(next,{reusedGeneration:foreign}));
  await expect(t.mutation(internal.imports.publish,{importId:next})).rejects.toThrow('reutilizada');
  await t.run(ctx=>ctx.db.patch(next,{reusedGeneration:first}));
  await t.mutation(internal.imports.publish,{importId:next});
  expect(await user.query(api.businesses.current,{})).toMatchObject({activeImportId:first,latestImportId:next,revision:2});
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
