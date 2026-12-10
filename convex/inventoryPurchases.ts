import {v, ConvexError} from 'convex/values';
import {paginationOptsValidator} from 'convex/server';
import {internalMutation, query} from './_generated/server';
import {requireBusiness} from './access';
import {inventoryOrder} from '../lib/inventory-order-fields';
import {buildInventoryInsights, validateInventoryRange} from '../lib/inventory-insights.mjs';
import {addDays, businessDay} from '../lib/vendty-schedule.mjs';
import {inventoryCatalog} from './inventoryCatalog';
import {matchDispapelesProduct} from '../lib/dispapeles-matching.mjs';
import {variantKey} from '../lib/inventory-stock.mjs';
import {dispapelesPeriod} from '../lib/dispapeles-source.mjs';

export const dashboard = query({
  args:{businessId:v.id('businesses'), from:v.optional(v.string()), to:v.optional(v.string())},
  handler:async(ctx, {businessId, from, to}) => {
    await requireBusiness(ctx, businessId);
    const [latest, earliest, review] = await Promise.all([
      ctx.db.query('inventoryPurchases').withIndex('by_business_status_date', q => q.eq('businessId', businessId).eq('status', 'received')).order('desc').first(),
      ctx.db.query('inventoryPurchases').withIndex('by_business_status_date', q => q.eq('businessId', businessId).eq('status', 'received')).first(),
      ctx.db.query('inventoryPurchases').withIndex('by_business_status_date', q => q.eq('businessId', businessId).eq('status', 'review')).first()
    ]);
    const end = to ?? latest?.order?.confirmedAt.slice(0, 10) ?? businessDay();
    let start:string;
    try { validateInventoryRange(end, end); start = from ?? addDays(end, -89); validateInventoryRange(start, end); }
    catch (error) { throw new ConvexError(error instanceof Error ? error.message : 'Fechas inválidas.'); }
    const period = {from:start, to:end, firstDay:earliest?.order?.confirmedAt.slice(0, 10), lastDay:latest?.order?.confirmedAt.slice(0, 10) ?? businessDay(), hasReview:!!review};
    const result = await ctx.db.query('inventoryPurchases').withIndex('by_business_status_date', q => q.eq('businessId', businessId).eq('status', 'received').gte('order.confirmedAt', `${start}T00:00:00`).lt('order.confirmedAt', `${addDays(end, 1)}T00:00:00`))
      .paginate({numItems:1001, cursor:null, maximumBytesRead:4 * 1024 * 1024});
    if (!result.isDone || result.page.length > 1000 || result.pageStatus === 'SplitRequired') return {...period, data:null, error:'Este período contiene demasiados datos. Acorta las fechas para calcular métricas completas.'};
    return {...period, error:null, data:buildInventoryInsights(result.page, {from:start, to:end})};
  }
});

export const list = query({
  args:{businessId:v.id('businesses'), from:v.optional(v.string()), to:v.optional(v.string()), paginationOpts:paginationOptsValidator},
  handler:async(ctx, {businessId, from, to, paginationOpts}) => {
    await requireBusiness(ctx, businessId);
    if (from !== undefined || to !== undefined) {
      try { validateInventoryRange(from, to); }
      catch (error) { throw new ConvexError(error instanceof Error ? error.message : 'Fechas inválidas.'); }
      return await ctx.db.query('inventoryPurchases').withIndex('by_business_date', q => q.eq('businessId', businessId).gte('order.confirmedAt', `${from}T00:00:00`).lt('order.confirmedAt', `${addDays(to!, 1)}T00:00:00`)).order('desc').paginate(paginationOpts);
    }
    return await ctx.db.query('inventoryPurchases').withIndex('by_business', q => q.eq('businessId', businessId)).order('desc').paginate(paginationOpts);
  }
});

export const receive = internalMutation({
  args:{connectionId:v.id('gmailConnections'), lease:v.string(), messageId:v.string(), orderNumber:v.string(), order:v.optional(inventoryOrder), error:v.optional(v.string()), source:v.optional(v.literal('dispapeles'))},
  handler:async(ctx, {connectionId, lease, messageId, orderNumber, order, error, source}) => {
    const connection = await ctx.db.get(connectionId);
    if (!connection || connection.syncLeaseToken !== lease || (connection.syncLeaseUntil ?? 0) <= Date.now()) throw new Error('La conexión Gmail fue cancelada o su turno expiró.');
    if ((!order && !error) || (order && error) || (order && order.orderNumber !== orderNumber)) throw new Error('Pedido de inventario inválido.');
    source ??= order?.source;
    if (order && source !== order.source) throw new Error('El proveedor del pedido no coincide.');
    if (order?.source === 'dispapeles' && !order.confirmedAt.startsWith(`${dispapelesPeriod().year}-`)) return null;
    const businessId = connection.businessId, mailbox = connection.email;
    const prior = await ctx.db.query('inventoryPurchases').withIndex('by_message', q => q.eq('businessId', businessId).eq('mailbox', mailbox).eq('messageId', messageId)).unique();
    if (prior && !(source === 'dispapeles' && prior.source === source && prior.status === 'review' && !prior.order && order)) return prior._id;
    const received = await ctx.db.query('inventoryPurchases').withIndex('by_order', q => q.eq('businessId', businessId).eq('orderNumber', orderNumber).eq('status', 'received')).unique();
    if (order && received) {
      if (JSON.stringify(order) === JSON.stringify(received.order)) {
        if (prior) await ctx.db.delete(prior._id);
        return received._id;
      }
      error = 'Ya existe un pedido recibido con este número y datos diferentes. Revisa el correo antes de registrarlo.';
    }
    if (order?.source === 'dispapeles' && !error) {
      const business = await ctx.db.get(businessId);
      const settings = await ctx.db.query('inventorySettings').withIndex('by_business', q => q.eq('businessId', businessId)).unique();
      const catalog = business && settings ? await inventoryCatalog(ctx, business, settings.warehouse) : [];
      for (const item of order.items) {
        if (item.category !== 'B' || !Number.isSafeInteger(item.unitsPerPack) || item.unitsPerPack! <= 0) throw new Error('Presentación de bebida inválida.');
        const key = variantKey(item.name, item.options);
        const previous = await ctx.db.query('inventoryMappings').withIndex('by_key', q => q.eq('businessId', businessId).eq('key', key)).unique();
        const product = matchDispapelesProduct(item, catalog);
        if (!previous && product) await ctx.db.insert('inventoryMappings', {businessId, key, components:[{code:product.code, units:item.unitsPerPack!}], revision:1});
      }
    }
    const fields = {businessId, mailbox, messageId, orderNumber, source, status:error ? 'review' as const : 'received' as const, order, error, createdAt:prior?.createdAt ?? Date.now()};
    if (prior) {
      await ctx.db.patch(prior._id, fields);
      return prior._id;
    }
    return await ctx.db.insert('inventoryPurchases', fields);
  }
});
