import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAuthBackend, sessionIdentity } from "./auth-helpers";
import { api, internal } from "../convex/_generated/api";
import { buildFacts } from "../lib/analytics.mjs";

import {readSnapshot} from '../convex/aws';
vi.mock('../convex/aws',async(importOriginal)=>({...await importOriginal<typeof import('../convex/aws')>(),readSnapshot:vi.fn()}));

const email = "summary@example.test",
  password = "A protected test password 483!";
beforeEach(() => {
  vi.stubEnv("S3_PREFIX", "");
  vi.stubEnv("AUTH_ALLOWED_EMAILS", email);
  vi.stubEnv("CONVEX_CLOUD_URL", "https://test.convex.cloud");
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

async function setup() {
  const t = createAuthBackend();
  await t.mutation(internal.users.provisionOwner, { email, password });
  const login = await t.mutation(api.auth.signInWithUsernamePassword, {
    username: email,
    password,
  });
  if (login.status !== "complete") throw Error("Authentication failed");
  const owner = t.withIdentity(sessionIdentity(login.tokens));
  const businessId = await owner.mutation(api.businesses.create, {
    name: "Summary",
  });
  const invoices = [
    {
      key: "a",
      day: "2026-12-01",
      hour: "12",
      warehouse: "Central",
      payment: "Cash",
      internal: false,
      quantity: 0.5,
      net: "100000000",
      gross: "119000000",
      cost: "40000000",
    },
    {
      key: "b",
      day: "2026-12-01",
      hour: "12",
      warehouse: "North",
      payment: "Card",
      internal: false,
      quantity: 1,
      net: "200000000",
      gross: "238000000",
      cost: "100000000",
    },
    {
      key: "c",
      day: "2026-12-01",
      hour: "14",
      warehouse: "Central",
      payment: "Cash",
      internal: true,
      quantity: 2,
      net: "50000000",
      gross: "59500000",
      cost: "60000000",
    },
    {
      key: "d",
      day: "2026-12-02",
      hour: "12",
      warehouse: "Central",
      payment: "Card",
      internal: false,
      quantity: 0.25,
      net: "40000000",
      gross: "47600000",
      cost: "10000000",
    },
  ].map((row) => ({
    ...row,
    returned: 0,
    tax: (BigInt(row.gross) - BigInt(row.net)).toString(),
    profit: (BigInt(row.net) - BigInt(row.cost)).toString(),
    discount: "0",
    mixed: false,
    lines: [
      {
        ...row,
        code: "A",
        product: "Arepa",
        category: "Food",
        supplier: "Supplier",
        returned: 0,
        tax: (BigInt(row.gross) - BigInt(row.net)).toString(),
        profit: (BigInt(row.net) - BigInt(row.cost)).toString(),
        discount: "0",
      },
    ],
  }));
  for(const invoice of invoices){
    const line=invoice.lines[0];
    invoice.lines=['A','B'].map(code=>({...line,code,product:code==='A'?'Arepa':'Bebida',quantity:line.quantity/2,...Object.fromEntries(['net','gross','tax','cost','profit','discount'].map(key=>[key,(BigInt(line[key as keyof typeof line])/2n).toString()]))}));
  }
  await t.run(async (ctx) => {
    const generation = await ctx.db.insert("imports", {
      businessId,
      filename: "summary.xlsx",
      size: 1,
      objectKey: "summary",
      source: "upload",
      status: "published",
      createdAt: 1000,
    });
    await ctx.db.patch(businessId, { activeImportId: generation, revision: 1 });
    for (const row of invoices)
      await ctx.db.insert("invoiceSummaries", {
        businessId,
        generation,
        key: row.key,
        day: row.day,
        data: row,
      });
    const facts = buildFacts(invoices);
    for (let ordinal = 0; ordinal < facts.length; ordinal++)
      await ctx.db.insert("facts", {
        businessId,
        generation,
        ordinal,
        day: facts[ordinal].day,
        kind: facts[ordinal].kind,
        data: facts[ordinal],
      });
    await ctx.db.insert("gmailConnections", {
      businessId,
      email: "mail@example.test",
      status: "connected",
      query: "q",
      encryptedTokens: "do-not-return",
      lastSyncAt: 2000,
    });
    await ctx.db.insert("vendtyCoverage", {
      businessId,
      ranges: [{ from: "2026-12-01", to: "2026-12-02" }],
      updatedAt: 3000,
    });
  });
  const snapshot = {version:1,invoices,facts:buildFacts(invoices)};
  await t.run(ctx=>ctx.db.patch(businessId,{snapshotKey:'snapshots/'+businessId+'/report.json',snapshotVersion:'version-1',from:'2026-12-01',to:'2026-12-02'}));
  vi.mocked(readSnapshot).mockResolvedValue(Buffer.from(JSON.stringify(snapshot)));
  return { t, owner, businessId, snapshot };
}

test('historical reports match reactive reports with filters and unfiltered coverage',async()=>{
  const {owner,businessId}=await setup();
  for(const selection of [{},{scope:'internal' as const},{warehouse:'Central',hour:'12',payment:'Cash',scope:'external' as const}]){
    const args={businessId,from:'2026-01-01',to:'2026-12-31',breakdown:'warehouse' as const,...selection};
    const live=await owner.query(api.analytics.dashboard,{...args,includeCoverage:true});
    const report=await owner.action(api.historicalAnalytics.calculate,{...args,comparison:true});
    expect(report.current).toEqual(live);
    expect(report.current.observedDays).toEqual(['2026-12-01','2026-12-02']);
    expect(report.current.confirmedRanges).toEqual([{from:'2026-12-01',to:'2026-12-02'}]);
    expect(report.previous?.revision).toBe(report.current.revision);
    expect(report.previous?.invoiceCount).toBe(0);
    expect(report.current.baskets[0].support).toBe(1);
    expect(report.current.baskets[0].aToB).toBe(1);
    expect(report.current.baskets[0].count).toBe(report.current.invoiceCount);
  }
  expect(readSnapshot).toHaveBeenCalledTimes(3);
  expect(readSnapshot).toHaveBeenCalledWith(`snapshots/${businessId}/report.json`,'version-1',100*1024*1024);
});

test('multi-year reports include leap days and omit unrequested comparison',async()=>{
  const {owner,businessId}=await setup();
  const result=await owner.action(api.historicalAnalytics.calculate,{businessId,from:'2024-01-01',to:'2026-12-31'});
  expect(result.current.daily).toHaveLength(1096);
  expect(result.current.daily.some(row=>row.day==='2024-02-29')).toBe(true);
  expect(result).not.toHaveProperty('previous');
  expect(result.current).not.toHaveProperty('productHourly');
});

test('product hourly analysis matches live and historical reports without requiring new snapshot fields',async()=>{
  const {owner,businessId}=await setup();
  const base={businessId,from:'2026-12-01',to:'2026-12-02',scope:'external' as const,warehouse:'Central',includeProductHours:true};
  const live=await owner.query(api.analytics.dashboard,{...base,includeCoverage:true});
  const historical=await owner.action(api.historicalAnalytics.calculate,base);
  expect(historical.current).toEqual(live);
  expect(live.productHourly).toHaveLength(24);
  expect(live.productHourly?.filter(hour=>hour.products.length).map(hour=>hour.hour)).toEqual(['12']);
  expect(live.productHourly?.[12].products.map(({code,net,quantity,invoiceCount})=>({code,net,quantity,invoiceCount}))).toEqual([
    {code:'A',net:'70000000',quantity:0.375,invoiceCount:2},
    {code:'B',net:'70000000',quantity:0.375,invoiceCount:2},
  ]);
  const withoutHours=await owner.query(api.analytics.dashboard,{...base,includeProductHours:false});
  expect(withoutHours).not.toHaveProperty('productHourly');
});

test('historical reads reject unauthenticated and other-owner access before S3',async()=>{
  const {t,owner,businessId}=await setup();
  const args={businessId,from:'2026-01-01',to:'2026-12-31'};
  await expect(t.action(api.historicalAnalytics.calculate,args)).rejects.toThrow('Acceso no autorizado');
  await t.run(async ctx=>{
    const other=await ctx.db.insert('users',{email:'other@example.test'});
    await ctx.db.patch(businessId,{ownerId:other});
  });
  await expect(owner.action(api.historicalAnalytics.calculate,args)).rejects.toThrow('Negocio no autorizado');
  expect(readSnapshot).not.toHaveBeenCalled();
});

test('historical reads validate dates, business archive prefix, version and snapshot format',async()=>{
  const {t,owner,businessId}=await setup();
  const args={businessId,from:'2026-01-01',to:'2026-12-31'};
  for(const dates of [{from:'2026-02-30'},{from:'2027-01-01'},{from:'2000-01-01'}]){
    await expect(owner.action(api.historicalAnalytics.calculate,{...args,...dates})).rejects.toThrow();
  }
  await t.run(ctx=>ctx.db.patch(businessId,{snapshotKey:'snapshots/another-business/report.json'}));
  await expect(owner.action(api.historicalAnalytics.calculate,args)).rejects.toThrow('no está disponible');
  expect(readSnapshot).not.toHaveBeenCalled();
  await t.run(ctx=>ctx.db.patch(businessId,{snapshotKey:`snapshots/${businessId}/report.json`,snapshotVersion:undefined}));
  await expect(owner.action(api.historicalAnalytics.calculate,args)).rejects.toThrow('no está disponible');
  await t.run(ctx=>ctx.db.patch(businessId,{snapshotVersion:'version-1'}));
  vi.mocked(readSnapshot).mockResolvedValueOnce(Buffer.from(JSON.stringify({version:2,invoices:[],facts:[]})));
  await expect(owner.action(api.historicalAnalytics.calculate,args)).rejects.toThrow('no es compatible');
});

test('publication during a read cannot mix revisions or coverage',async()=>{
  const {t,owner,businessId,snapshot}=await setup();
  vi.mocked(readSnapshot).mockImplementationOnce(async()=>{
    await t.run(async ctx=>{
      await ctx.db.patch(businessId,{revision:2,snapshotVersion:'version-2'});
      const ledger=await ctx.db.query('vendtyCoverage').first();
      await ctx.db.patch(ledger!._id,{ranges:[{from:'2025-01-01',to:'2026-12-31'}]});
    });
    return Buffer.from(JSON.stringify(snapshot));
  });
  const report=await owner.action(api.historicalAnalytics.calculate,{businessId,from:'2026-01-01',to:'2026-12-31',comparison:true});
  expect(report.current.revision).toBe(1);
  expect(report.previous?.revision).toBe(1);
  expect(report.current.confirmedRanges).toEqual([{from:'2026-12-01',to:'2026-12-02'}]);
});

test('history above the reactive invoice cap computes without reading invoice tables',async()=>{
  const {owner,businessId,snapshot}=await setup();
  const invoices=Array.from({length:10001},(_,i)=>({...snapshot.invoices[0],key:String(i)}));
  vi.mocked(readSnapshot).mockResolvedValueOnce(Buffer.from(JSON.stringify({version:1,invoices,facts:buildFacts(invoices)})));
  const result=await owner.action(api.historicalAnalytics.calculate,{businessId,from:'2026-01-01',to:'2026-12-31'});
  expect(result.current.invoiceCount).toBe(10001);
  expect(result.current.totals.quantity).toBe(5000.5);
  expect(result.current.median).toBe('119000000');
});

test('removed access during calculation prevents returning the historical result',async()=>{
  const {owner,businessId,snapshot}=await setup();
  vi.mocked(readSnapshot).mockImplementationOnce(async()=>{
    vi.stubEnv('AUTH_ALLOWED_EMAILS','');
    return Buffer.from(JSON.stringify(snapshot));
  });
  await expect(owner.action(api.historicalAnalytics.calculate,{businessId,from:'2026-01-01',to:'2026-12-31'})).rejects.toThrow('Acceso no autorizado');
});

test('missing historical archive is an explicit error and invoice pagination keeps its existing range support',async()=>{
  const {t,owner,businessId}=await setup();
  await t.run(ctx=>ctx.db.patch(businessId,{snapshotKey:undefined,snapshotVersion:undefined}));
  await expect(owner.action(api.historicalAnalytics.calculate,{businessId,from:'2026-01-01',to:'2026-12-31'})).rejects.toThrow('No hay un archivo histórico');
  const invoices=await owner.query(api.analytics.invoices,{businessId,from:'2000-01-01',to:'2026-12-31'});
  expect(invoices.page).toHaveLength(4);
});

test('oversized historical responses fail explicitly rather than silently truncating rankings',async()=>{
  const {owner,businessId,snapshot}=await setup();
  const product=snapshot.facts.find(row=>row.kind==='product')!;
  const products=Array.from({length:7000},(_,i)=>({...product,key:String(i),label:'x'.repeat(1000)}));
  vi.mocked(readSnapshot).mockResolvedValueOnce(Buffer.from(JSON.stringify({...snapshot,facts:[...snapshot.facts.filter(row=>row.kind!=='product'),...products]})));
  await expect(owner.action(api.historicalAnalytics.calculate,{businessId,from:'2026-01-01',to:'2026-12-31'})).rejects.toThrow('resultado histórico es demasiado grande');
});
