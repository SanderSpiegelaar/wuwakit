import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

import { echoItem, resonatorState, weaponItem } from "./wos";

const accountFields = { userId: v.string(), updatedAt: v.number() };

export const publicVersion = v.object({
  version: v.string(),
  manifestUrl: v.optional(v.string()),
  manifestHash: v.optional(v.string()),
  gameDataUrl: v.string(),
  gameDataHash: v.string(),
});

export const versionRow = v.object({
  ...publicVersion.fields,
  releasedAt: v.number(),
});

export const entityRow = v.object({
  version: v.string(),
  kind: v.union(
    v.literal("resonator"),
    v.literal("weapon"),
    v.literal("echo"),
    v.literal("sonata"),
    v.literal("item")
  ),
  gameId: v.number(),
  slug: v.string(),
  payloadJson: v.string(),
});

export const convenePull = v.object({
  pullHash: v.string(),
  cardPoolType: v.number(),
  resourceId: v.number(),
  name: v.string(),
  qualityLevel: v.number(),
  rawServerTime: v.string(),
  timeOrdinal: v.number(),
  serverRegion: v.string(),
  pulledAt: v.number(),
});

export const conveneCoverage = v.object({
  cardPoolType: v.number(),
  oldestPullAt: v.optional(v.number()),
  lastImportAt: v.number(),
  lastImportOutcome: v.union(
    v.literal("in_progress"),
    v.literal("complete"),
    v.literal("failed")
  ),
  gapEndsAt: v.optional(v.number()),
});

export default defineSchema({
  convenePulls: defineTable({ ...convenePull.fields, userId: v.string() })
    .index("by_user_pool", [
      "userId",
      "cardPoolType",
      "pulledAt",
      "timeOrdinal",
    ])
    .index("by_user_hash", ["userId", "pullHash"]),
  conveneCoverage: defineTable({
    ...conveneCoverage.fields,
    userId: v.string(),
  }).index("by_user_pool", ["userId", "cardPoolType"]),
  syncTokens: defineTable({
    userId: v.string(),
    tokenHash: v.string(),
    deviceName: v.string(),
    createdAt: v.number(),
    lastUsedAt: v.optional(v.number()),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_user", ["userId"]),
  syncBatches: defineTable({
    userId: v.string(),
    deviceId: v.id("syncTokens"),
    batchId: v.string(),
    applied: v.array(v.string()),
    createdAt: v.number(),
  })
    .index("by_device_batch", ["deviceId", "batchId"])
    .index("by_device_created", ["deviceId", "createdAt"]),
  echoes: defineTable({ ...echoItem.fields, ...accountFields })
    .index("by_user_instance", ["userId", "instanceId"])
    .index("by_user_fingerprint", ["userId", "fingerprint"]),
  weapons: defineTable({ ...weaponItem.fields, ...accountFields }).index(
    "by_user_instance",
    ["userId", "instanceId"]
  ),
  resonators: defineTable({ ...resonatorState.fields, ...accountFields }).index(
    "by_user_resonator",
    ["userId", "resonatorId"]
  ),
  gameVersions: defineTable({
    ...versionRow.fields,
    isActive: v.boolean(),
  })
    .index("by_active", ["isActive"])
    .index("by_version", ["version"]),
  gameEntities: defineTable(entityRow)
    .index("by_version_kind_game_id", ["version", "kind", "gameId"])
    .index("by_slug", ["version", "slug"]),
});
