import {v} from 'convex/values';
import {paginationOptsValidator} from 'convex/server';
import {internalMutation, query} from './_generated/server';
import {requireBusiness} from './access';
import {inventoryOrder} from '../lib/inventory-order-fields';

export const list = query({
  args:{businessId:v.id('businesses'), paginationOpts:paginationOptsValidator},
  handler:async(ctx, {businessId, paginationOpts}) => {
    await requireBusiness(ctx, businessId);
    return await ctx.db.query('inventoryPurchases').withIndex('by_business', q => q.eq('businessId', businessId)).order('desc').paginate(paginationOpts);
  }
});

export const receive = internalMutation({
  args:{connectionId:v.id('gmailConnections'), lease:v.string(), messageId:v.string(), orderNumber:v.string(), order:v.optional(inventoryOrder), error:v.optional(v.string())},
  handler:async(ctx, {connectionId, lease, messageId, orderNumber, order, error}) => {
    const connection = await ctx.db.get(connectionId);
    if (!connection || connection.syncLeaseToken !== lease || (connection.syncLeaseUntil ?? 0) <= Date.now()) throw new Error('La conexión Gmail fue cancelada o su turno expiró.');
    if ((!order && !error) || (order && error) || (order && order.orderNumber !== orderNumber)) throw new Error('Pedido de inventario inválido.');
    const businessId = connection.businessId, mailbox = connection.email;
    const prior = await ctx.db.query('inventoryPurchases').withIndex('by_message', q => q.eq('businessId', businessId).eq('mailbox', mailbox).eq('messageId', messageId)).unique();
    if (prior) return prior._id;
    const received = await ctx.db.query('inventoryPurchases').withIndex('by_order', q => q.eq('businessId', businessId).eq('orderNumber', orderNumber).eq('status', 'received')).unique();
    if (order && received) {
      if (JSON.stringify(order) === JSON.stringify(received.order)) return received._id;
      error = 'Ya existe un pedido recibido con este número y datos diferentes. Revisa el correo antes de registrarlo.';
    }
    return await ctx.db.insert('inventoryPurchases', {businessId, mailbox, messageId, orderNumber, status:error ? 'review' : 'received', order, error, createdAt:Date.now()});
  }
});
