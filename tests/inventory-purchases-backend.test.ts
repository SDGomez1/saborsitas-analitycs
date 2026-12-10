import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {createAuthBackend, sessionIdentity} from './auth-helpers';
import {api, internal} from '../convex/_generated/api';
import {encryptTokens} from '../lib/gmail-security.mjs';
import {inventoryQuery} from '../lib/inventory-order-source.mjs';
import {parseInventoryOrder} from '../lib/inventory-order-parser.mjs';
import {sampleHtml, sampleMessage} from './fixtures/inventory-order.mjs';
import {readFileSync} from 'node:fs';
import {parseDispapelesPage} from '../lib/dispapeles-parser.mjs';
import {variantKey} from '../lib/inventory-stock.mjs';

const email = 'owner@example.test', key = Buffer.alloc(32, 7);
const putObject = vi.hoisted(() => vi.fn(async () => ({versionId:'v1'})));
vi.mock('../convex/aws', async original => ({...await original<typeof import('../convex/aws')>(), putObject}));

beforeEach(() => {
  vi.useFakeTimers({toFake:['Date', 'setTimeout', 'clearTimeout']});
  vi.setSystemTime(new Date('2026-12-04T20:00:00Z'));
  putObject.mockClear();
  for (const [name, value] of Object.entries({AUTH_ALLOWED_EMAILS:email, CONVEX_CLOUD_URL:'https://test.convex.cloud', CONVEX_SITE_URL:'https://test.convex.site', GMAIL_CLIENT_ID:'client', GMAIL_CLIENT_SECRET:'secret', TOKEN_ENCRYPTION_KEY:key.toString('base64')})) vi.stubEnv(name, value);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function setup() {
  const t = createAuthBackend();
  const password = 'A protected test password 483!';
  const userId = await t.mutation(internal.users.provisionOwner, {email, password});
  const signedIn = await t.mutation(api.auth.signInWithUsernamePassword, {username:email, password});
  if (signedIn.status !== 'complete') throw Error('Sign-in failed');
  const owner = t.withIdentity(sessionIdentity(signedIn.tokens));
  const businessId = await owner.mutation(api.businesses.create, {name:'Test inventory'});
  const encryptedTokens = encryptTokens({accessToken:'access', refreshToken:'refresh', expiresAt:Date.now() + 3600000}, key);
  const connectionId = await t.mutation(internal.gmailData.saveConnection, {businessId, userId, epoch:0, email, encryptedTokens});
  return {t, owner, businessId, connectionId};
}

test('received inventory is independent of sales, scoped to its owner and deduplicated by supplier order', async () => {
  const {t, owner, businessId, connectionId} = await setup();
  await t.mutation(internal.gmailData.claim, {connectionId, lease:'lease'});
  const args = {connectionId, lease:'lease', messageId:'first', orderNumber:'38622', order:parseInventoryOrder(sampleHtml, '38622')};
  const id = await t.mutation(internal.inventoryPurchases.receive, args);
  expect(await t.mutation(internal.inventoryPurchases.receive, args)).toBe(id);
  expect(await t.mutation(internal.inventoryPurchases.receive, {...args, messageId:'redelivery'})).toBe(id);
  const listing = await owner.query(api.inventoryPurchases.list, {businessId, paginationOpts:{numItems:20, cursor:null}});
  expect(listing.page).toHaveLength(1);
  expect(listing.page[0]).toMatchObject({status:'received', order:{quantity:60, totalCents:45510000}});
  expect((await owner.query(api.businesses.current, {}))?.revision).toBe(0);
  expect(await owner.query(api.imports.list, {businessId})).toEqual([]);
  await expect(t.query(api.inventoryPurchases.list, {businessId, paginationOpts:{numItems:20, cursor:null}})).rejects.toThrow();
  const foreignBusiness = await t.run(async ctx => {
    const ownerId = await ctx.db.insert('users', {email:'other@example.test'});
    return ctx.db.insert('businesses', {ownerId, name:'Other', timezone:'America/Bogota', revision:0});
  });
  await expect(owner.query(api.inventoryPurchases.list, {businessId:foreignBusiness, paginationOpts:{numItems:20, cursor:null}})).rejects.toThrow();
  await t.mutation(internal.inventoryPurchases.receive, {...args, messageId:'changed', order:{...args.order, customer:'CHANGED'}});
  const changed = await owner.query(api.inventoryPurchases.list, {businessId, paginationOpts:{numItems:20, cursor:null}});
  expect(changed.page.filter(row => row.status === 'received')).toHaveLength(1);
  expect(changed.page.find(row => row.status === 'review')?.error).toContain('datos diferentes');
  await owner.mutation(api.gmail.disconnect, {businessId});
  await expect(t.mutation(internal.inventoryPurchases.receive, {...args, messageId:'after-disconnect'})).rejects.toThrow('cancelada');
  expect((await owner.query(api.inventoryPurchases.list, {businessId, paginationOpts:{numItems:20, cursor:null}})).page).toHaveLength(2);
});

test.each([
  {inventoryOrdersEnabled:true, query:'from:noreply@mailer.ww-api.com subject:"Sabrositas las arepas cuadradas Confirmación de pedido"'},
  {inventoryOrdersEnabled:undefined, query:'has:attachment filename:xlsx'},
  {inventoryOrdersEnabled:true, query:`(has:attachment filename:xlsx) OR (${inventoryQuery()})`},
])('existing connections restrict their query and reset old cursors once: $query', async legacy => {
  const {t, connectionId} = await setup();
  await t.run(ctx => ctx.db.patch(connectionId, {...legacy, initialSync:false, historyId:'old', syncMode:'full', pageToken:'old-page', syncStartHistoryId:'old-start', syncHistoryId:'old-baseline'}));
  const first = await t.mutation(internal.gmailData.claim, {connectionId, lease:'first'});
  expect(first).toMatchObject({inventoryOrdersEnabled:true, initialSync:false, query:inventoryQuery()});
  const saved = await t.query(internal.gmailData.connection, {connectionId});
  for (const field of ['historyId', 'pageToken', 'syncMode', 'syncStartHistoryId', 'syncHistoryId'] as const) {
    expect(first?.[field]).toBeUndefined();
    expect(saved?.[field]).toBeUndefined();
  }
  await t.mutation(internal.gmailData.checkpoint, {connectionId, lease:'first', patch:{complete:true, historyId:'new'}});
  const second = await t.mutation(internal.gmailData.claim, {connectionId, lease:'second'});
  expect(second?.historyId).toBe('new');
  expect(second?.initialSync).toBe(false);
  expect(second?.query).toBe(first?.query);
  await t.run(ctx => ctx.db.patch(connectionId, {syncLeaseUntil:Date.now() - 1}));
  await expect(t.mutation(internal.inventoryPurchases.receive, {connectionId, lease:'second', messageId:'expired', orderNumber:'38622', order:parseInventoryOrder(sampleHtml, '38622')})).rejects.toThrow('expiró');
});

const invoiceBytes = readFileSync(new URL('./fixtures/dispapeles.zip', import.meta.url));
const invoicePage = JSON.parse(readFileSync(new URL('./fixtures/dispapeles-page.json', import.meta.url), 'utf8'));
const invoiceNumber = 'FVNB5230770';
const beverageOrder = () => ({...parseDispapelesPage(invoicePage, invoiceNumber), source:'dispapeles' as const});
const beverageMessage = () => ({internalDate:String(Date.parse('2026-12-09T05:22:06-05:00')),payload:{headers:[
  {name:'From', value:'Facturación <factura.electronica@dispapeles.com>'},
  {name:'Subject', value:`890903858;INDUSTRIA NACIONAL DE GASEOSAS S.A.S.;${invoiceNumber};01;INDUSTRIA NACIONAL DE GASEOSAS S.A.S.`},
], parts:[{filename:'invoice.zip', mimeType:'application/zip', body:{size:invoiceBytes.length, attachmentId:'zip'}}]}});

test.each([
  ['rateLimitExceeded', 'error'],
  ['userRateLimitExceeded', 'error'],
  ['insufficientPermissions', 'reconnect'],
  ['ACCESS_TOKEN_SCOPE_INSUFFICIENT', 'reconnect'],
])('Gmail 403 %s preserves retryability unless authorization is missing', async (reason, status) => {
  const {t, connectionId} = await setup();
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({error:{errors:[{reason}]}}, {status:403})));
  await t.action(internal.gmailActions.syncMailbox, {connectionId});
  expect((await t.query(internal.gmailData.connection, {connectionId}))?.status).toBe(status);
});

test('Dispapeles full and history sync extracts ZIP PDFs, deduplicates deliveries and records failures for review', async () => {
  const {t, owner, businessId, connectionId} = await setup();
  let history = false;
  const spoofed = beverageMessage(); spoofed.payload.headers[0].value = '"factura.electronica@dispapeles.com" <other@example.test>';
  const credit = beverageMessage(); credit.payload.headers[1].value = credit.payload.headers[1].value.replace(';01;', ';91;');
  const oversized = beverageMessage(); oversized.payload.parts[0].body.size = 11 * 1024 * 1024;
  const fetchMock = vi.fn(async (input:string) => {
    const url = new URL(input), path = url.pathname;
    if (path.endsWith('/profile')) return Response.json({historyId:'100'});
    if (path.endsWith('/messages')) {
      expect(url.searchParams.get('q')).toContain('from:factura.electronica@dispapeles.com');
      return Response.json({messages:['invoice', 'spoofed', 'credit', 'broken', 'oversized'].map(id => ({id}))});
    }
    if (path.endsWith('/history')) {
      history = true;
      return Response.json({historyId:'110', history:[{messagesAdded:[{message:{id:'redelivery'}}]}]});
    }
    if (path.endsWith('/attachments/zip')) return Response.json({data:path.includes('/broken/') ? Buffer.alloc(invoiceBytes.length).toString('base64url') : invoiceBytes.toString('base64url')});
    const messages:Record<string, unknown> = {invoice:beverageMessage(), redelivery:beverageMessage(), broken:beverageMessage(), spoofed, credit, oversized};
    if (messages[path.split('/').at(-1)!]) return Response.json(messages[path.split('/').at(-1)!]);
    throw Error(`Unexpected request ${path}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  await t.action(internal.gmailActions.syncMailbox, {connectionId});
  const purchases = await owner.query(api.inventoryPurchases.list, {businessId, paginationOpts:{numItems:20, cursor:null}});
  expect(purchases.page).toHaveLength(3);
  expect(purchases.page.find(row => row.messageId === 'invoice')).toMatchObject({source:'dispapeles', status:'received', order:{quantity:9, totalCents:15771600, items:expect.arrayContaining([expect.objectContaining({category:'B', unitsPerPack:12})])}});
  expect(purchases.page.filter(row => row.status === 'review')).toHaveLength(2);
  expect(fetchMock.mock.calls.filter(([url]) => url.includes('/attachments/'))).toHaveLength(2);
  await t.action(internal.gmailActions.syncMailbox, {connectionId});
  expect(history).toBe(true);
  expect((await owner.query(api.inventoryPurchases.list, {businessId, paginationOpts:{numItems:20, cursor:null}})).page).toHaveLength(3);
  expect((await t.query(internal.gmailData.connection, {connectionId}))?.historyId).toBe('110');
  expect(await owner.query(api.imports.list, {businessId})).toEqual([]);
});

test('reprocessing a corrected invoice replaces only its failed parse and never duplicates stock', async () => {
  const {t, owner, businessId, connectionId} = await setup();
  await t.mutation(internal.gmailData.claim, {connectionId, lease:'retry'});
  const args = {connectionId, lease:'retry', messageId:'invoice-retry', orderNumber:invoiceNumber, source:'dispapeles' as const};
  const id = await t.mutation(internal.inventoryPurchases.receive, {...args, error:'Old parser did not support multiple cases'});
  expect(await t.mutation(internal.inventoryPurchases.receive, {...args, order:beverageOrder()})).toBe(id);
  expect(await t.mutation(internal.inventoryPurchases.receive, {...args, order:beverageOrder()})).toBe(id);
  const result = await owner.query(api.inventoryPurchases.list, {businessId,paginationOpts:{numItems:20,cursor:null}});
  expect(result.page).toHaveLength(1);
  expect(result.page[0]).toMatchObject({status:'received',order:{orderNumber:invoiceNumber}});
  expect(result.page[0].error).toBeUndefined();
  expect(await t.query(internal.gmailData.processedMessages,{connectionId,messageIds:['invoice-retry','new-invoice']})).toEqual(['invoice-retry']);
  await t.mutation(internal.inventoryPurchases.receive,{connectionId,lease:'retry',messageId:'legacy-review',orderNumber:'legacy',error:'Invalid confirmation date'});
  expect(await t.query(internal.gmailData.processedMessages,{connectionId,messageIds:['legacy-review']})).toEqual(['legacy-review']);
  await expect(t.mutation(internal.gmailData.restart, {connectionId})).rejects.toThrow('sincronización actual');
  await t.mutation(internal.gmailData.checkpoint, {connectionId, lease:'retry', patch:{complete:true, historyId:'100'}});
  await t.mutation(internal.gmailData.restart, {connectionId});
  expect((await t.query(internal.gmailData.connection, {connectionId}))?.historyId).toBeUndefined();
});

test('a new Colombia year resets the Gmail cursor and incremental sync skips older beverage messages', async () => {
  const {t,connectionId}=await setup();
  await t.run(ctx=>ctx.db.patch(connectionId,{initialSync:false,historyId:'old-history'}));
  vi.setSystemTime(new Date('2027-01-01T05:00:00Z'));
  const claimed=await t.mutation(internal.gmailData.claim,{connectionId,lease:'new-year'});
  expect(claimed?.query).toBe(inventoryQuery());
  expect(claimed?.historyId).toBeUndefined();
  await t.mutation(internal.gmailData.checkpoint,{connectionId,lease:'new-year',patch:{complete:true,historyId:'new-history'}});
  vi.stubGlobal('fetch',vi.fn(async(input:string)=>{
    const path=new URL(input).pathname;
    if(path==='/token')return Response.json({access_token:'renewed',expires_in:3600});
    if(path.endsWith('/history'))return Response.json({historyId:'next-history',history:[{messagesAdded:[{message:{id:'last-year'}}]}]});
    if(path.endsWith('/messages/last-year'))return Response.json(beverageMessage());
    throw Error(`Older invoices must not download attachments: ${path}`);
  }));
  await t.action(internal.gmailActions.syncMailbox,{connectionId});
  expect(await t.run(ctx=>ctx.db.query('inventoryPurchases').collect())).toEqual([]);
  expect((await t.query(internal.gmailData.connection,{connectionId}))?.status).toBe('connected');
});

test('only current-year beverage invoices are received and explicit cleanup preserves current invoices and other suppliers', async () => {
  const {t,businessId,connectionId}=await setup();
  await t.mutation(internal.gmailData.claim,{connectionId,lease:'year'});
  const order=beverageOrder(),oldOrder={...order,confirmedAt:'2025-12-09T05:22:06'};
  const args={connectionId,lease:'year',messageId:'old',orderNumber:invoiceNumber,order:oldOrder};
  expect(await t.mutation(internal.inventoryPurchases.receive,args)).toBeNull();
  const current=await t.mutation(internal.inventoryPurchases.receive,{...args,messageId:'current',order});
  const old=await t.run(ctx=>ctx.db.insert('inventoryPurchases',{businessId,mailbox:email,messageId:'old',source:'dispapeles',orderNumber:invoiceNumber,status:'received',order:oldOrder,createdAt:Date.now()}));
  const legacy=await t.run(ctx=>ctx.db.insert('inventoryPurchases',{businessId,mailbox:email,messageId:'arepa',orderNumber:'38622',status:'received',order:parseInventoryOrder(sampleHtml,'38622'),createdAt:Date.now()}));
  const invoice={id:old,orderNumber:invoiceNumber,confirmedAt:oldOrder.confirmedAt};
  await expect(t.mutation(internal.cleanup.dispapelesOutsideYear,{businessId,invoices:[{...invoice,id:current!}]})).rejects.toThrow('limpieza');
  await expect(t.mutation(internal.cleanup.dispapelesOutsideYear,{businessId,invoices:[{...invoice,id:legacy}]})).rejects.toThrow('limpieza');
  expect(await t.mutation(internal.cleanup.dispapelesOutsideYear,{businessId,invoices:[invoice]})).toBe(1);
  expect(await t.run(ctx=>ctx.db.query('inventoryPurchases').collect())).toHaveLength(2);
});

test('beverage mappings use the current warehouse catalog, preserve existing choices and allow reviewed B relationships', async () => {
  const {t, owner, businessId, connectionId} = await setup();
  const order = beverageOrder();
  await t.run(async ctx => {
    await ctx.db.insert('inventorySettings', {businessId, warehouse:'Main', targetDays:3, enabled:false});
    const generation = await ctx.db.insert('imports', {businessId, filename:'sales.xlsx', size:1, objectKey:'sales', source:'upload', status:'published', createdAt:Date.now()});
    await ctx.db.patch(businessId, {activeImportId:generation});
    for (const [code, name, warehouse] of [
      ['BG_10', 'Ginger ALE 400ml', 'Main'],
      ['BG_07', 'Coca Cola 400ml', 'Main'],
      ['BG_03', 'FUZE MANGO 400ML PET', 'Main'],
      ['BG_04', 'FUZE MANZANA 400ML PET', 'Main'],
      ['BG_04_DUP', 'FUZE MANZANA 400ML PET', 'Main'],
      ['BG_23', 'FUZE NEGRO LIMON PET 400', 'Other'],
      ['AA_01', 'FUZE NEGRO DURAZNO PET 400', 'Main'],
      ['BG_ZERO', 'Coca Cola Zero 400ml', 'Main'],
    ]) await ctx.db.insert('facts', {businessId, generation, ordinal:0, kind:'product', day:'2025-01-01', data:{kind:'product', key:code, label:name, warehouse, day:'2025-01-01'}});
    await ctx.db.insert('inventoryMappings', {businessId, key:variantKey(order.items[0].name, order.items[0].options), components:[{code:'BG_10', units:24}], revision:2});
  });
  await t.mutation(internal.gmailData.claim, {connectionId, lease:'invoice'});
  const args = {connectionId, lease:'invoice', messageId:'invoice', orderNumber:invoiceNumber, order};
  const id = await t.mutation(internal.inventoryPurchases.receive, args);
  expect(await t.mutation(internal.inventoryPurchases.receive, {...args, messageId:'redelivery'})).toBe(id);
  const mappings = await t.run(ctx => ctx.db.query('inventoryMappings').collect());
  expect(mappings).toHaveLength(4);
  expect(mappings.find(row => row.components[0].code === 'BG_10')).toMatchObject({components:[{units:24}], revision:2});
  expect(mappings.find(row => row.components[0].code === 'BG_07')).toMatchObject({components:[{units:12}], revision:1});
  expect(mappings.some(row => row.components[0].code === 'BG_04')).toBe(false);
  expect(mappings.some(row => row.components[0].code === 'BG_23')).toBe(false);
  const item = order.items[3];
  const mapping = {businessId, name:item.name, options:item.options, components:[{code:'BG_04', units:6}], revision:0};
  await expect(owner.mutation(api.inventory.saveMapping, {...mapping, components:[{code:'AA_01', units:6}]})).rejects.toThrow('categoría B');
  await expect(owner.mutation(api.inventory.saveMapping, {...mapping, components:[{code:'BG_23', units:6}]})).rejects.toThrow('categoría B');
  await expect(t.mutation(api.inventory.saveMapping, mapping)).rejects.toThrow();
  await owner.mutation(api.inventory.saveMapping, mapping);
  await expect(owner.mutation(api.inventory.saveMapping, mapping)).rejects.toThrow('cambió');
  const dashboard = await owner.query(api.inventory.dashboard, {businessId, refresh:0});
  expect(dashboard.beverageCatalog.some(row => row.code === 'BG_04')).toBe(true);
  expect(dashboard.variants.filter(row => row.category === 'B')).toHaveLength(8);
  await t.mutation(internal.inventoryPurchases.receive, {connectionId, lease:'invoice', messageId:'unreadable', orderNumber:'FVNB999', source:'dispapeles', error:'PDF inválido'});
  expect(await owner.query(api.inventory.dashboard, {businessId, refresh:0})).toMatchObject({hasReview:false, beverageHasReview:true});
  const forecast = await owner.query(internal.inventory.forecastContext, {businessId});
  expect(forecast.purchases).toEqual([]);
  expect(forecast.mappings).toEqual([]);
  expect(forecast.hasReview).toBe(false);
});

test('full and history sync only ingest matching inventory confirmations and ignore Excel attachments', async () => {
  const {t, owner, businessId, connectionId} = await setup();
  expect((await t.query(internal.gmailData.connection, {connectionId}))?.query).toBe(inventoryQuery());
  const attachmentMessage = sampleMessage();
  attachmentMessage.payload.parts[1].body = {size:Buffer.byteLength(sampleHtml), attachmentId:'html-body'} as any;
  const excelPart = {filename:'26042025_2359_cierre_turno.xlsx', body:{size:3, attachmentId:'shift-closing'}};
  attachmentMessage.payload.parts.push(excelPart as any);
  const malformed = sampleMessage(sampleHtml.replace('$ 99000.00', '$ 1.00'));
  const unrelated = sampleMessage(); unrelated.payload.headers[0].value = 'someone@example.test';
  unrelated.payload.parts.push(excelPart as any);
  const wrongSubject = sampleMessage(); wrongSubject.payload.headers[1].value = 'Cierre de turno';
  wrongSubject.payload.parts.push(excelPart as any);
  const spoofed = sampleMessage(); spoofed.payload.headers[0].value = '"noreply@mailer.ww-api.com" <other@example.test>';
  spoofed.payload.parts.push(excelPart as any);
  const excel = {payload:{parts:[{...excelPart, body:{size:3, data:Buffer.from('zip').toString('base64url')}}]}};
  let history = false;
  const fetchMock = vi.fn(async (input:string) => {
    const url = new URL(input), path = url.pathname;
    if (path.endsWith('/profile')) return Response.json({historyId:'100'});
    if (path.endsWith('/messages')) {
      expect(url.searchParams.get('q')).toBe(`(${inventoryQuery()}) newer_than:30d`);
      return Response.json({messages:['good', 'bad', 'unrelated', 'wrongSubject', 'spoofed', 'excel'].map(id => ({id}))});
    }
    if (path.endsWith('/history')) {
      history = true;
      expect(url.searchParams.get('startHistoryId')).toBe('100');
      return Response.json({historyId:'110', history:[{messagesAdded:['redelivery', 'unrelated', 'wrongSubject', 'spoofed', 'excel', 'newOrder'].map(id => ({message:{id}}))}]});
    }
    if (path.endsWith('/attachments/html-body')) return Response.json({data:Buffer.from(sampleHtml).toString('base64url')});
    const messages:Record<string, unknown> = {good:attachmentMessage, bad:malformed, unrelated, wrongSubject, spoofed, excel, redelivery:sampleMessage(), newOrder:sampleMessage(sampleHtml.replaceAll('38622', '38734'), '38734')};
    const message = messages[path.split('/').at(-1)!];
    if (message) return Response.json(message);
    throw Error(`Unexpected request ${path}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  await t.action(internal.gmailActions.syncMailbox, {connectionId});
  expect(await owner.query(api.gmail.status, {businessId})).toMatchObject({status:'connected'});
  const purchases = await owner.query(api.inventoryPurchases.list, {businessId, paginationOpts:{numItems:20, cursor:null}});
  expect(purchases.page).toHaveLength(2);
  expect(purchases.page.find(row => row.messageId === 'good')?.status).toBe('received');
  expect(purchases.page.find(row => row.messageId === 'bad')?.status).toBe('review');
  expect(await owner.query(api.imports.list, {businessId})).toEqual([]);
  expect(putObject).not.toHaveBeenCalled();
  await t.action(internal.gmailActions.syncMailbox, {connectionId});
  expect(history).toBe(true);
  const afterHistory = await owner.query(api.inventoryPurchases.list, {businessId, paginationOpts:{numItems:20, cursor:null}});
  expect(afterHistory.page).toHaveLength(3);
  expect(afterHistory.page.find(row => row.orderNumber === '38734')).toMatchObject({status:'received', messageId:'newOrder'});
  expect(await owner.query(api.imports.list, {businessId})).toEqual([]);
  expect(putObject).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.map(([input]) => new URL(input).pathname).filter(path => path.includes('/attachments/'))).toEqual(['/gmail/v1/users/me/messages/good/attachments/html-body']);
  expect((await t.query(internal.gmailData.connection, {connectionId}))?.historyId).toBe('110');
});

test('inventory dashboard aggregates beyond list pagination using confirmation dates and enforces access', async () => {
  const {t, owner, businessId} = await setup();
  const order = parseInventoryOrder(sampleHtml, '38622');
  await t.run(async ctx => {
    for (let i = 0; i < 25; i++) await ctx.db.insert('inventoryPurchases', {businessId, mailbox:email, messageId:`m${i}`, orderNumber:String(i), status:'received', createdAt:0, order:{...order, orderNumber:String(i)}});
    await ctx.db.insert('inventoryPurchases', {businessId, mailbox:email, messageId:'review', orderNumber:'review', status:'review', createdAt:Date.now(), order, error:'Review'});
    await ctx.db.insert('inventoryPurchases', {businessId, mailbox:email, messageId:'old', orderNumber:'old', status:'received', createdAt:Date.now(), order:{...order, orderNumber:'old', confirmedAt:'2026-11-01T22:14:00'}});
  });
  const args = {businessId, from:'2026-12-01', to:'2026-12-31'};
  const result = await owner.query(api.inventoryPurchases.dashboard, args);
  expect(result.error).toBeNull();
  expect(result.hasReview).toBe(true);
  expect(result.data).toMatchObject({orderCount:25, quantity:'1500', total:'11377500000000'});
  const defaultRange = await owner.query(api.inventoryPurchases.dashboard, {businessId});
  expect(defaultRange.to).toBe('2026-12-02');
  expect(defaultRange.data?.orderCount).toBe(26);
  expect((await owner.query(api.inventoryPurchases.dashboard, {...args, from:'2026-12-03'})).data?.orderCount).toBe(0);
  await expect(t.query(api.inventoryPurchases.dashboard, args)).rejects.toThrow();
  const foreignBusiness = await t.run(async ctx => {
    const ownerId = await ctx.db.insert('users', {email:'other@example.test'});
    return ctx.db.insert('businesses', {ownerId, name:'Other', timezone:'America/Bogota', revision:0});
  });
  await expect(owner.query(api.inventoryPurchases.dashboard, {...args, businessId:foreignBusiness})).rejects.toThrow();
  for (const bad of [{to:'invalid'}, {from:'2026-02-30'}, {from:'2024-01-01'}, {from:'2027-01-01'}]) await expect(owner.query(api.inventoryPurchases.dashboard, {...args, ...bad})).rejects.toThrow();
  await expect(owner.query(api.inventoryPurchases.dashboard, {businessId, to:'invalid'})).rejects.toThrow('fechas válidas');
  expect((await owner.query(api.businesses.current, {}))?.revision).toBe(0);
});

test('purchase periods filter confirmation dates before pagination and keep legacy unfiltered access', async () => {
  const {t, owner, businessId} = await setup();
  const order = parseInventoryOrder(sampleHtml, '38622');
  await t.run(async ctx => {
    for (const [messageId, confirmedAt] of [
      ['before', '2026-11-30T23:59:59'],
      ['start', '2026-12-01T00:00:00'],
      ['middle', '2026-12-02T12:00:00'],
      ['end', '2026-12-03T23:59:59'],
      ['after', '2026-12-04T00:00:00'],
    ]) await ctx.db.insert('inventoryPurchases', {businessId, mailbox:email, messageId, orderNumber:messageId, status:'received', createdAt:Date.now(), order:{...order, confirmedAt}});
    await ctx.db.insert('inventoryPurchases', {businessId, mailbox:email, messageId:'review', orderNumber:'review', status:'review', createdAt:Date.now(), order:{...order, confirmedAt:'2026-12-02T13:00:00'}, error:'Review'});
    await ctx.db.insert('inventoryPurchases', {businessId, mailbox:email, messageId:'undated', orderNumber:'undated', status:'review', createdAt:Date.now(), error:'Missing date'});
  });
  const args = {businessId, from:'2026-12-01', to:'2026-12-03'};
  const first = await owner.query(api.inventoryPurchases.list, {...args, paginationOpts:{numItems:2, cursor:null}});
  expect(first.page.map(row => row.messageId)).toEqual(['end', 'review']);
  expect(first.isDone).toBe(false);
  const next = await owner.query(api.inventoryPurchases.list, {...args, paginationOpts:{numItems:2, cursor:first.continueCursor}});
  expect(next.page.map(row => row.messageId)).toEqual(['middle', 'start']);
  const summary = await owner.query(api.inventoryPurchases.dashboard, args);
  expect(summary).toMatchObject({from:args.from, to:args.to, firstDay:'2026-11-30', lastDay:'2026-12-04', data:{orderCount:3, quantity:'180'}});
  const singleDay = await owner.query(api.inventoryPurchases.list, {...args, from:'2026-12-03', paginationOpts:{numItems:20, cursor:null}});
  expect(singleDay.page.map(row => row.messageId)).toEqual(['end']);
  const empty = await owner.query(api.inventoryPurchases.list, {...args, from:'2026-10-01', to:'2026-10-31', paginationOpts:{numItems:20, cursor:null}});
  expect(empty.page).toEqual([]);
  const unfiltered = await owner.query(api.inventoryPurchases.list, {businessId, paginationOpts:{numItems:20, cursor:null}});
  expect(unfiltered.page).toHaveLength(7);
  expect(unfiltered.page[0].messageId).toBe('undated');
  for (const range of [{from:'2026-12-01'}, {to:'2026-12-03'}, {from:'2026-02-30', to:'2026-12-03'}, {from:'2026-12-04', to:'2026-12-01'}, {from:'2024-01-01', to:'2026-12-03'}]) {
    await expect(owner.query(api.inventoryPurchases.list, {businessId, ...range, paginationOpts:{numItems:20, cursor:null}})).rejects.toThrow();
  }
  await expect(t.query(api.inventoryPurchases.list, {...args, paginationOpts:{numItems:20, cursor:null}})).rejects.toThrow();
});

test('inventory dashboard refuses partial totals when the result exceeds its row budget', async () => {
  const {t, owner, businessId} = await setup();
  const order = parseInventoryOrder(sampleHtml, '38622');
  await t.run(async ctx => {
    for (let i = 0; i < 1001; i++) await ctx.db.insert('inventoryPurchases', {businessId, mailbox:email, messageId:`m${i}`, orderNumber:String(i), status:'received', createdAt:0, order:{...order, orderNumber:String(i)}});
  });
  const result = await owner.query(api.inventoryPurchases.dashboard, {businessId, from:'2026-12-01', to:'2026-12-31'});
  expect(result.data).toBeNull();
  expect(result.error).toContain('Acorta las fechas');
});

test('inventory dashboard refuses partial totals when large orders reach its byte budget', async () => {
  const {t, owner, businessId} = await setup();
  const order = parseInventoryOrder(sampleHtml, '38622');
  const largeItems = [{...order.items[0], options:'x'.repeat(600000)}];
  await t.run(async ctx => {
    for (let i = 0; i < 10; i++) await ctx.db.insert('inventoryPurchases', {businessId, mailbox:email, messageId:`m${i}`, orderNumber:String(i), status:'received', createdAt:0, order:{...order, items:largeItems, orderNumber:String(i)}});
  });
  const result = await owner.query(api.inventoryPurchases.dashboard, {businessId, from:'2026-12-01', to:'2026-12-31'});
  expect(result.data).toBeNull();
  expect(result.error).toContain('Acorta las fechas');
});
