import {v} from 'convex/values';

export const inventoryOrder = v.object({
  source:v.optional(v.literal('dispapeles')),
  roundingCents:v.optional(v.number()),
  orderNumber:v.string(), confirmedAt:v.string(), customer:v.string(),
  paymentMethod:v.string(), shippingMethod:v.string(),
  items:v.array(v.object({name:v.string(), options:v.string(), quantity:v.number(), unitPriceCents:v.number(), totalCents:v.number(), category:v.optional(v.literal('B')), supplierCode:v.optional(v.string()), unitOfMeasure:v.optional(v.string()), unitsPerPack:v.optional(v.number())})),
  quantity:v.number(), subtotalCents:v.number(), shippingCents:v.number(), taxCents:v.number(), totalCents:v.number()
});
