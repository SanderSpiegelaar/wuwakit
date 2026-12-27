import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { action, internalMutation, mutation, query } from "./_generated/server";
import { authComponent, requireUserId } from "./auth";

export function resolveDevice(ctx: QueryCtx, tokenHash: string) {
  return ctx.db
    .query("syncTokens")
    .withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash))
    .unique();
}

export function currentDevice(ctx: QueryCtx, userId: string) {
  return ctx.db
    .query("syncTokens")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

async function accountRows(
  ctx: QueryCtx,
  userId: string,
  limit: number,
  sameGameAccount = false
) {
  const history = sameGameAccount
    ? []
    : [
        // Coverage goes first, so half-cleared history never counts as complete.
        ctx.db
          .query("conveneCoverage")
          .withIndex("by_user_pool", (q) => q.eq("userId", userId)),
        ctx.db
          .query("convenePulls")
          .withIndex("by_user_pool", (q) => q.eq("userId", userId)),
        ctx.db
          .query("materials")
          .withIndex("by_user_item", (q) => q.eq("userId", userId)),
      ];
  const tables = [
    ctx.db
      .query("echoes")
      .withIndex("by_user_instance", (q) => q.eq("userId", userId)),
    ctx.db
      .query("weapons")
      .withIndex("by_user_instance", (q) => q.eq("userId", userId)),
    ctx.db
      .query("resonators")
      .withIndex("by_user_resonator", (q) => q.eq("userId", userId)),
    ...history,
  ];
  for (const table of tables) {
    // biome-ignore lint/performance/noAwaitInLoops: stop at the first nonempty table to bound each read.
    const rows = await table.take(limit);
    if (rows.length) {
      return rows;
    }
  }
  return [];
}

export const pairingState = query({
  args: {},
  returns: v.object({
    device: v.union(
      v.null(),
      v.object({
        deviceId: v.id("syncTokens"),
        deviceName: v.string(),
        createdAt: v.number(),
        lastUsedAt: v.optional(v.number()),
      })
    ),
    hasData: v.boolean(),
  }),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const device = await currentDevice(ctx, userId);
    return {
      device: device && {
        deviceId: device._id,
        deviceName: device.deviceName,
        createdAt: device.createdAt,
        lastUsedAt: device.lastUsedAt,
      },
      hasData: (await accountRows(ctx, userId, 1)).length > 0,
    };
  },
});

async function removeDevice(ctx: MutationCtx, deviceId: Id<"syncTokens">) {
  await ctx.db.delete("syncTokens", deviceId);
  await ctx.scheduler.runAfter(0, internal.sync.clearBatches, { deviceId });
}

export const revoke = mutation({
  args: { deviceId: v.id("syncTokens") },
  returns: v.null(),
  handler: async (ctx, { deviceId }) => {
    const device = await currentDevice(ctx, await requireUserId(ctx));
    if (device?._id === deviceId) {
      await removeDevice(ctx, deviceId);
    }
  },
});

const confirmation = { sameGameAccount: v.optional(v.boolean()) };

export const beginPair = internalMutation({
  args: confirmation,
  returns: v.boolean(),
  handler: async (ctx, { sameGameAccount }) => {
    const userId = await requireUserId(ctx);
    if (
      sameGameAccount === undefined &&
      (await accountRows(ctx, userId, 1)).length
    ) {
      return false;
    }
    const device = await currentDevice(ctx, userId);
    if (device) {
      await removeDevice(ctx, device._id);
    }
    return true;
  },
});

export async function clearPairingStep(
  ctx: MutationCtx,
  userId: string,
  sameGameAccount?: boolean
) {
  if (await currentDevice(ctx, userId)) {
    throw new ConvexError("Already paired");
  }
  const rows = await accountRows(ctx, userId, 500, sameGameAccount);
  if (rows.length) {
    if (sameGameAccount === undefined) {
      throw new ConvexError("Inventory changed");
    }
    await Promise.all(rows.map((row) => ctx.db.delete(row._id)));
    return rows.length;
  }
  return 0;
}

export const advancePair = internalMutation({
  args: { ...confirmation, deviceName: v.string(), tokenHash: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { sameGameAccount, deviceName, tokenHash }) => {
    const userId = await requireUserId(ctx);
    if (await clearPairingStep(ctx, userId, sameGameAccount)) {
      return false;
    }
    await ctx.db.insert("syncTokens", {
      userId,
      tokenHash,
      deviceName,
      createdAt: Date.now(),
    });
    return true;
  },
});

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  );
}

export async function hashToken(token: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );
  return hex(new Uint8Array(digest));
}

export const pair = action({
  args: { deviceName: v.string(), ...confirmation },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, args): Promise<string | null> => {
    const deviceName = args.deviceName.trim();
    if (!deviceName) {
      throw new ConvexError("Device name required");
    }
    const { sameGameAccount } = args;
    if (
      !(await ctx.runMutation(internal.devices.beginPair, { sameGameAccount }))
    ) {
      return null;
    }
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    const step = {
      deviceName,
      sameGameAccount,
      tokenHash: await hashToken(token),
    };
    let paired = false;
    while (!paired) {
      // biome-ignore lint/performance/noAwaitInLoops: each batch must see the previous commit.
      paired = await ctx.runMutation(internal.devices.advancePair, step);
    }
    return token;
  },
});

export const deleteAccountStep = internalMutation({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const device = await currentDevice(ctx, userId);
    if (device) {
      await ctx.db.delete("syncTokens", device._id);
    }
    if (await clearPairingStep(ctx, userId, false)) {
      return false;
    }
    // Include batches from older devices whose scheduled cleanup hasn't run.
    const batches = await ctx.db
      .query("syncBatches")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(500);
    if (batches.length) {
      await Promise.all(
        batches.map((row) => ctx.db.delete("syncBatches", row._id))
      );
      return false;
    }

    // Keep the empty reads and auth removal atomic. A concurrent write forces
    // a retry here or must recheck the deleted session or device itself.
    const adapter = authComponent.adapter(ctx)({});
    const where = [{ field: "userId", value: userId }];
    await adapter.deleteMany({ model: "session", where });
    await adapter.deleteMany({ model: "account", where });
    await adapter.delete({
      model: "user",
      where: [{ field: "id", value: userId }],
    });
    return true;
  },
});

export const deleteAccount = action({
  args: {},
  returns: v.null(),
  handler: async (ctx): Promise<null> => {
    let done = false;
    while (!done) {
      // biome-ignore lint/performance/noAwaitInLoops: each chunk needs its own transaction.
      done = await ctx.runMutation(internal.devices.deleteAccountStep, {});
    }
    return null;
  },
});
