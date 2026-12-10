import {ConvexError} from 'convex/values';
import type {QueryCtx} from './_generated/server';
import type {Doc} from './_generated/dataModel';

export async function inventoryCatalog(ctx: Pick<QueryCtx, 'db'>, business: Doc<'businesses'>, warehouse: string) {
  if (!business.activeImportId) return [];
  const generation = business.activeImportId;
  const catalog: {code:string, name:string}[] = [];
  let code: string | null = null;
  let name: string | null = null;
  const scope = (q: any) => q.eq('generation', generation).eq('kind', 'product').eq('data.warehouse', warehouse);
  while (true) {
    let row: Doc<'facts'> | null = code === null ? null : await ctx.db.query('facts').withIndex('by_generation_product_catalog', q => scope(q).eq('data.key', code).gt('data.label', name)).first();
    if (!row) row = await ctx.db.query('facts').withIndex('by_generation_product_catalog', q => code === null ? scope(q) : scope(q).gt('data.key', code)).first();
    if (!row) break;
    if (typeof row.data.key !== 'string' || typeof row.data.label !== 'string') throw new ConvexError('El reporte contiene un producto sin código o nombre válido.');
    code = row.data.key;
    name = row.data.label;
    catalog.push({code:code!, name:name!});
    if (catalog.length > 1000) throw new ConvexError('El catálogo excede el límite de productos. No se asignan coincidencias parciales.');
  }
  return catalog;
}
