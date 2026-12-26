import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const publicVersion = v.object({
  version: v.string(),
  manifestUrl: v.optional(v.string()),
  manifestHash: v.optional(v.string()),
  gameDataUrl: v.string(),
  gameDataHash: v.string(),
});

export default defineSchema({
  gameVersions: defineTable({
    ...publicVersion.fields,
    releasedAt: v.number(),
    isActive: v.boolean(),
  })
    .index("by_active", ["isActive"])
    .index("by_version", ["version"]),
  gameEntities: defineTable({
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
  })
    .index("by_version_kind_game_id", ["version", "kind", "gameId"])
    .index("by_slug", ["version", "slug"]),
});
