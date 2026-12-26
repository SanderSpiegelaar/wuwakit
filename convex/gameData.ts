// biome-ignore-all lint/style/useFilenamingConvention: Convex derives the public gameData:activeVersion path from this filename.
import { v } from "convex/values";
import { query } from "./_generated/server";
import { publicVersion } from "./schema";

export const activeVersion = query({
  args: {},
  returns: v.union(publicVersion, v.null()),
  handler: async (ctx) => {
    const row = await ctx.db
      .query("gameVersions")
      .withIndex("by_active", (q) => q.eq("isActive", true))
      .unique();
    if (!row) {
      return null;
    }
    const { version, manifestUrl, manifestHash, gameDataUrl, gameDataHash } =
      row;
    return { version, manifestUrl, manifestHash, gameDataUrl, gameDataHash };
  },
});
