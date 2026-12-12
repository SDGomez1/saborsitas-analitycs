import { v } from "convex/values";

export const closureFields = {
  shiftId: v.string(),
  warehouse: v.string(),
  register: v.string(),
  openedAt: v.string(),
  closedAt: v.string(),
  openingCents: v.number(),
  salesCents: v.number(),
  expectedCents: v.number(),
  reportedCents: v.number(),
};
