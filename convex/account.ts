import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import type { Infer } from "convex/values";
import { query } from "./_generated/server";
import { requireUserId } from "./auth";
import { echoItem, resonatorState, weaponItem } from "./wos";

type Item = Infer<typeof echoItem | typeof weaponItem | typeof resonatorState>;

export function accountRow<T extends Item>(userId: string, item: T) {
  return { ...item, userId, updatedAt: Date.now() };
}

function recordOnly<T extends Item>({
  _id,
  _creationTime,
  userId,
  updatedAt,
  ...record
}: T & {
  _id: string;
  _creationTime: number;
  userId: string;
  updatedAt: number;
}) {
  return record;
}

const args = { paginationOpts: paginationOptsValidator };

export const listEchoes = query({
  args,
  returns: paginationResultValidator(echoItem),
  handler: async (ctx, { paginationOpts }) => {
    const userId = await requireUserId(ctx);
    const result = await ctx.db
      .query("echoes")
      .withIndex("by_user_instance", (q) => q.eq("userId", userId))
      .paginate(paginationOpts);
    return { ...result, page: result.page.map(recordOnly) };
  },
});

export const listWeapons = query({
  args,
  returns: paginationResultValidator(weaponItem),
  handler: async (ctx, { paginationOpts }) => {
    const userId = await requireUserId(ctx);
    const result = await ctx.db
      .query("weapons")
      .withIndex("by_user_instance", (q) => q.eq("userId", userId))
      .paginate(paginationOpts);
    return { ...result, page: result.page.map(recordOnly) };
  },
});

export const listResonators = query({
  args,
  returns: paginationResultValidator(resonatorState),
  handler: async (ctx, { paginationOpts }) => {
    const userId = await requireUserId(ctx);
    const result = await ctx.db
      .query("resonators")
      .withIndex("by_user_resonator", (q) => q.eq("userId", userId))
      .paginate(paginationOpts);
    return { ...result, page: result.page.map(recordOnly) };
  },
});
