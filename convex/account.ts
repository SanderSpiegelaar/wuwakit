import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import type { Infer } from "convex/values";
import { v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import { query } from "./_generated/server";
import { requireUserId } from "./auth";
import { conveneCoverage, convenePull } from "./schema";
import { echoItem, resonatorState, weaponItem } from "./wos";

type Item = Infer<typeof echoItem | typeof weaponItem | typeof resonatorState>;

export function accountRow<T extends Item>(userId: string, item: T) {
  return { ...item, userId, updatedAt: Date.now() };
}

function recordOnly<
  T extends Item | Infer<typeof convenePull | typeof conveneCoverage>,
>({
  _id,
  _creationTime,
  userId,
  updatedAt,
  ...record
}: T & {
  _id: string;
  _creationTime: number;
  userId: string;
  updatedAt?: number;
}) {
  return record;
}

const args = { paginationOpts: paginationOptsValidator };

export const listEchoes = query({
  args,
  returns: paginationResultValidator(echoItem),
  handler: async (ctx, { paginationOpts }) => {
    const userId = await requireUserId(ctx);
    return echoPage(ctx, userId, paginationOpts);
  },
});

export async function echoPage(
  ctx: QueryCtx,
  userId: string,
  paginationOpts: Infer<typeof paginationOptsValidator>
) {
  const result = await ctx.db
    .query("echoes")
    .withIndex("by_user_instance", (q) => q.eq("userId", userId))
    .paginate(paginationOpts);
  return { ...result, page: result.page.map(recordOnly) };
}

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

export const listPulls = query({
  args: { ...args, cardPoolType: v.number() },
  returns: paginationResultValidator(convenePull),
  handler: async (ctx, { paginationOpts, cardPoolType }) => {
    const userId = await requireUserId(ctx);
    const result = await ctx.db
      .query("convenePulls")
      .withIndex("by_user_pool", (q) =>
        q.eq("userId", userId).eq("cardPoolType", cardPoolType)
      )
      .paginate(paginationOpts);
    return { ...result, page: result.page.map(recordOnly) };
  },
});

export const listCoverage = query({
  args: {},
  returns: v.array(conveneCoverage),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const rows = await ctx.db
      .query("conveneCoverage")
      .withIndex("by_user_pool", (q) => q.eq("userId", userId))
      .take(256);
    return rows.map(recordOnly);
  },
});
