import type { Infer } from "convex/values";
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { entityRow, versionRow } from "./schema";

export const batch = v.union(
  v.object({ table: v.literal("gameVersions"), rows: v.array(versionRow) }),
  v.object({ table: v.literal("gameEntities"), rows: v.array(entityRow) })
);

// Convex validators cannot express integers or JSON text.
export function wellFormed(input: Infer<typeof batch>) {
  return (
    input.table === "gameVersions" ||
    input.rows.every((row) => {
      if (!(Number.isSafeInteger(row.gameId) && row.gameId > 0)) {
        return false;
      }
      try {
        JSON.parse(row.payloadJson);
        return true;
      } catch {
        return false;
      }
    })
  );
}

export const upsert = internalMutation({
  args: { input: batch },
  returns: v.null(),
  handler: async (ctx, { input }) => {
    if (input.table === "gameVersions") {
      for (const row of input.rows) {
        // biome-ignore lint/performance/noAwaitInLoops: repeated keys must see earlier writes.
        const existing = await ctx.db
          .query("gameVersions")
          .withIndex("by_version", (q) => q.eq("version", row.version))
          .unique();
        if (existing) {
          await ctx.db.replace("gameVersions", existing._id, {
            ...row,
            isActive: existing.isActive,
          });
        } else {
          await ctx.db.insert("gameVersions", { ...row, isActive: false });
        }
      }
    } else {
      for (const row of input.rows) {
        // biome-ignore lint/performance/noAwaitInLoops: repeated keys must see earlier writes.
        const existing = await ctx.db
          .query("gameEntities")
          .withIndex("by_version_kind_game_id", (q) =>
            q
              .eq("version", row.version)
              .eq("kind", row.kind)
              .eq("gameId", row.gameId)
          )
          .unique();
        if (existing) {
          await ctx.db.replace("gameEntities", existing._id, row);
        } else {
          await ctx.db.insert("gameEntities", row);
        }
      }
    }
    return null;
  },
});
