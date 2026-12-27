import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

import { literals } from "convex-helpers/validators";
import { echoItem, resonatorState, statKey, weaponItem } from "./wos";

const accountFields = { userId: v.string(), updatedAt: v.number() };

export const materialBalance = v.object({
  itemId: v.number(),
  quantity: v.number(),
});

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

export const guideRow = v.object({
  resonatorSlug: v.string(),
  source: literals("build_db", "prydwen", "tethys"),
  patchVersion: v.string(),
  scrapedAt: v.number(),
  recommendedSets: v.array(v.string()),
  erThreshold: v.number(),
  substatPriority: v.array(statKey),
  topWeapons: v.array(v.object({ slug: v.string(), relativePct: v.number() })),
  synergies: v.array(v.string()),
  tierRatings: v.object({
    endgame: v.string(),
    whimperingWastes: v.string(),
    value: v.string(),
  }),
  summaryNotes: v.optional(v.string()),
});

const basis = literals("utc", "server");
const interval = {
  startsAt: v.number(),
  startsBasis: basis,
  endsAt: v.number(),
  endsBasis: basis,
};

export const cycleRow = v.object({
  ...interval,
  mode: literals(
    "tower_of_adversity",
    "whimpering_wastes",
    "doubled_pawns_matrix"
  ),
  cycleId: v.string(),
  buffsJson: v.string(),
  stagesJson: v.string(),
});

export const bannerRow = v.object({
  ...interval,
  cardPoolType: v.number(),
  featuredIds: v.array(v.number()),
  patchVersion: v.string(),
  sourceUrl: v.string(),
});

export default defineSchema({
  metaGuides: defineTable(guideRow).index("by_resonator_source", [
    "resonatorSlug",
    "source",
  ]),
  endgameCycles: defineTable(cycleRow)
    .index("by_mode_active", ["mode", "endsAt"])
    .index("by_mode_cycle", ["mode", "cycleId"]),
  banners: defineTable(bannerRow).index("by_pool_start", [
    "cardPoolType",
    "startsAt",
  ]),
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
    .index("by_user", ["userId"])
    .index("by_device_batch", ["deviceId", "batchId"])
    .index("by_device_created", ["deviceId", "createdAt"]),
  materials: defineTable({ ...materialBalance.fields, ...accountFields }).index(
    "by_user_item",
    ["userId", "itemId"]
  ),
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
