import type { Infer } from "convex/values";
import { ConvexError, v } from "convex/values";
import { literals, validate } from "convex-helpers/validators";
import type { DiffError } from "../packages/shared-types/src/generated/DiffError";
import type { DiffResponse } from "../packages/shared-types/src/generated/DiffResponse";
import { SYNC_BATCH_LIMIT } from "../packages/shared-types/src/generated/SYNC_BATCH_LIMIT";
import type { ValidationCode } from "../packages/shared-types/src/generated/ValidationCode";
import { internal } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";
import { internalMutation, internalQuery } from "./_generated/server";
import { writeItem } from "./account";
import { resolveDevice } from "./devices";
import {
  echoError,
  echoItem,
  otherVersion,
  resonatorError,
  resonatorState,
  uint,
  uuid,
  weaponError,
  weaponItem,
} from "./wos";

export const authorized = internalQuery({
  args: { tokenHash: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { tokenHash }) =>
    Boolean(await resolveDevice(ctx, tokenHash)),
});

const upsert = { op: v.literal("upsert"), id: v.string() };
const change = v.union(
  v.object({ ...upsert, kind: v.literal("echo"), record: echoItem }),
  v.object({ ...upsert, kind: v.literal("weapon"), record: weaponItem }),
  v.object({ ...upsert, kind: v.literal("resonator"), record: resonatorState }),
  v.object({
    op: v.literal("remove"),
    kind: literals("echo", "weapon", "resonator"),
    id: v.string(),
  })
);
type Change = Infer<typeof change>;

function changeError(item: Change): ValidationCode | undefined {
  if (item.op === "remove") {
    const n = Number(item.id);
    const valid =
      item.kind === "resonator"
        ? uint(n, 0xff_ff_ff_ff) && String(n) === item.id
        : uuid.test(item.id);
    return valid ? undefined : "INVALID_FIELD";
  }
  const id =
    item.kind === "resonator"
      ? String(item.record.resonatorId)
      : item.record.instanceId;
  if (item.id !== id) {
    return "INVALID_FIELD";
  }
  switch (item.kind) {
    case "echo":
      return echoError(item.record);
    case "weapon":
      return weaponError(item.record);
    case "resonator":
      return resonatorError(item.record);
    default:
      return "INVALID_FIELD";
  }
}

const envelope = v.object({
  schemaVersion: v.number(),
  patch: v.string(),
  batchId: v.string(),
  // Validate entries individually to report the first failing index.
  changes: v.array(v.any()),
});

export function parseDiff(
  input: unknown
): DiffError | { batchId: string; changes: Change[] } {
  if (otherVersion(input)) {
    return {
      error: {
        code: "UNSUPPORTED_SCHEMA_VERSION",
        path: "schemaVersion",
        message: "Unsupported WOS schema version",
      },
    };
  }
  if (!validate(envelope, input)) {
    return {
      error: {
        code: validate(envelope, input, { allowUnknownFields: true })
          ? "UNKNOWN_FIELD"
          : "INVALID_FIELD",
        path: "$",
        message: "Invalid diff request",
      },
    };
  }
  if (input.changes.length > SYNC_BATCH_LIMIT) {
    return {
      error: {
        code: "INVALID_FIELD",
        path: "changes",
        message: `Expected at most ${SYNC_BATCH_LIMIT} changes`,
      },
    };
  }
  // Keep indexed receipts small enough to read and delete a full cleanup chunk.
  if (new TextEncoder().encode(input.batchId).length > 1024) {
    return {
      error: {
        code: "INVALID_FIELD",
        path: "batchId",
        message: "Batch ID exceeds 1024 bytes",
      },
    };
  }
  const changes: Change[] = [];
  for (const [index, entry] of input.changes.entries()) {
    const path = `changes[${index}]`;
    if (!validate(change, entry)) {
      const code = validate(change, entry, { allowUnknownFields: true })
        ? "UNKNOWN_FIELD"
        : "INVALID_FIELD";
      return { error: { code, path, message: "Invalid change" }, index };
    }
    const code = changeError(entry);
    if (code) {
      return {
        error: { code, path, message: "Invalid record or mismatched ID" },
        index,
      };
    }
    changes.push(entry);
  }
  return { batchId: input.batchId, changes };
}

async function applyChange(
  ctx: MutationCtx,
  userId: string,
  item: Change,
  index: number
) {
  const { kind, id } = item;
  const table = kind === "echo" ? "echoes" : "weapons";
  if (item.op === "upsert" && kind !== "resonator") {
    const other = kind === "echo" ? "weapons" : "echoes";
    const taken = await ctx.db
      .query(other)
      .withIndex("by_user_instance", (q) =>
        q.eq("userId", userId).eq("instanceId", id)
      )
      .unique();
    if (taken) {
      throw new ConvexError({
        error: {
          code: "DUPLICATE_INSTANCE_ID",
          path: `changes[${index}]`,
          message: "Instance ID already used",
        },
        index,
      });
    }
  }
  const previous =
    kind === "resonator"
      ? await ctx.db
          .query("resonators")
          .withIndex("by_user_resonator", (q) =>
            q.eq("userId", userId).eq("resonatorId", Number(id))
          )
          .unique()
      : await ctx.db
          .query(table)
          .withIndex("by_user_instance", (q) =>
            q.eq("userId", userId).eq("instanceId", id)
          )
          .unique();
  if (item.op === "remove") {
    if (previous) {
      await ctx.db.delete(previous._id);
    }
    return;
  }
  await writeItem(ctx, userId, item.record, previous?._id);
}

const cleanup = v.object({
  deviceId: v.id("syncTokens"),
  before: v.optional(v.number()),
});
async function prune(ctx: MutationCtx, args: Infer<typeof cleanup>) {
  const { deviceId, before } = args;
  const rows = await ctx.db
    .query("syncBatches")
    .withIndex("by_device_created", (q) => {
      const device = q.eq("deviceId", deviceId);
      return before === undefined ? device : device.lt("createdAt", before);
    })
    .take(250);
  await Promise.all(rows.map((row) => ctx.db.delete("syncBatches", row._id)));
  if (rows.length === 250) {
    await ctx.scheduler.runAfter(0, internal.sync.clearBatches, args);
  }
}

export const clearBatches = internalMutation({
  args: cleanup,
  returns: v.null(),
  handler: prune,
});

// Longer than the seven days above: a computer that was off can still repeat its last batch.
export const clearOldBatches = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const before = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const rows = await ctx.db
      .query("syncBatches")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", before))
      .take(250);
    await Promise.all(rows.map((row) => ctx.db.delete("syncBatches", row._id)));
    if (rows.length === 250) {
      await ctx.scheduler.runAfter(0, internal.sync.clearOldBatches, {});
    }
  },
});

export const applyDiff = internalMutation({
  args: {
    tokenHash: v.string(),
    batchId: v.string(),
    changes: v.array(change),
  },
  returns: v.union(
    v.null(),
    v.object({ batchId: v.string(), applied: v.array(v.string()) })
  ),
  handler: async (
    ctx,
    { tokenHash, batchId, changes }
  ): Promise<DiffResponse | null> => {
    const device = await resolveDevice(ctx, tokenHash);
    if (!device) {
      return null;
    }
    const { userId, _id: deviceId } = device;
    const stored = await ctx.db
      .query("syncBatches")
      .withIndex("by_device_batch", (q) =>
        q.eq("deviceId", deviceId).eq("batchId", batchId)
      )
      .unique();
    if (stored) {
      return { batchId, applied: stored.applied };
    }
    for (const [index, item] of changes.entries()) {
      // biome-ignore lint/performance/noAwaitInLoops: repeated IDs must see earlier changes in the same transaction.
      await applyChange(ctx, userId, item, index);
    }
    const now = Date.now();
    const applied = changes.map((item) => item.id);
    await prune(ctx, { deviceId, before: now - 7 * 24 * 60 * 60 * 1000 });
    await ctx.db.insert("syncBatches", {
      userId,
      deviceId,
      batchId,
      applied,
      createdAt: now,
    });
    await ctx.db.patch("syncTokens", deviceId, { lastUsedAt: now });
    return { batchId, applied };
  },
});
