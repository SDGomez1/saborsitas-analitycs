import {v} from 'convex/values';

export const inventoryOrder = v.object({
  orderNumber:v.string(), confirmedAt:v.string(), customer:v.string(),
  paymentMethod:v.string(), shippingMethod:v.string(),
  items:v.array(v.object({name:v.string(), options:v.string(), quantity:v.number(), unitPriceCents:v.number(), totalCents:v.number()})),
  quantity:v.number(), subtotalCents:v.number(), shippingCents:v.number(), taxCents:v.number(), totalCents:v.number()
});
