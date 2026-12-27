import type { Infer } from "convex/values";
import { v } from "convex/values";
import { validate } from "convex-helpers/validators";
import type { MutationCtx } from "./_generated/server";
import { internalMutation } from "./_generated/server";
import { activeRow } from "./gameData";
import { bannerRow, cycleRow, entityRow, guideRow, versionRow } from "./schema";

export const batch = v.union(
  v.object({ table: v.literal("metaGuides"), rows: v.array(guideRow) }),
  v.object({ table: v.literal("endgameCycles"), rows: v.array(cycleRow) }),
  v.object({ table: v.literal("banners"), rows: v.array(bannerRow) }),
  v.object({ table: v.literal("gameVersions"), rows: v.array(versionRow) }),
  v.object({ table: v.literal("gameEntities"), rows: v.array(entityRow) })
);

const resistance = v.optional(v.number());
// The decoded shape of `CycleStage` in wuwa-schema.
const enemy = {
  enemyLevel: v.optional(v.number()),
  resistances: v.optional(
    v.object({
      glacio: resistance,
      fusion: resistance,
      electro: resistance,
      aero: resistance,
      spectro: resistance,
      havoc: resistance,
    })
  ),
  enemyBaseDef: v.optional(v.number()),
};
const buffs = v.array(v.string());
const stages = v.record(
  v.string(),
  v.object({
    ...enemy,
    otherEnemies: v.optional(v.record(v.string(), v.object(enemy))),
  })
);

function validInterval(row: Infer<typeof cycleRow | typeof bannerRow>) {
  return (
    Number.isSafeInteger(row.startsAt) &&
    Number.isSafeInteger(row.endsAt) &&
    row.startsAt < row.endsAt
  );
}

// Validate the whole HTTP payload before starting the mutation.
export function wellFormed(input: Infer<typeof batch>) {
  try {
    switch (input.table) {
      case "gameVersions":
        return true;
      case "gameEntities":
        return input.rows.every((row) => {
          JSON.parse(row.payloadJson);
          return Number.isSafeInteger(row.gameId) && row.gameId > 0;
        });
      case "metaGuides":
        return input.rows.every(
          (row) =>
            Number.isSafeInteger(row.scrapedAt) &&
            Number.isFinite(row.erThreshold) &&
            row.topWeapons.every((weapon) =>
              Number.isFinite(weapon.relativePct)
            )
        );
      case "endgameCycles":
        return input.rows.every((row) => {
          const decoded: unknown = JSON.parse(row.stagesJson);
          return (
            validate(buffs, JSON.parse(row.buffsJson)) &&
            validate(stages, decoded) &&
            Object.values(decoded)
              .flatMap((stage) => [
                stage,
                ...Object.values(stage.otherEnemies ?? {}),
              ])
              .every(
                ({ enemyLevel = 1 }) =>
                  Number.isInteger(enemyLevel) &&
                  enemyLevel >= 0 &&
                  enemyLevel <= 0xff_ff
              ) &&
            validInterval(row)
          );
        });
      case "banners":
        return input.rows.every(
          (row) =>
            validInterval(row) &&
            Number.isInteger(row.cardPoolType) &&
            row.cardPoolType >= 0 &&
            row.cardPoolType <= 255 &&
            row.featuredIds.every(
              (id) => Number.isInteger(id) && id >= 0 && id <= 0xff_ff_ff_ff
            ) &&
            new URL(row.sourceUrl).protocol === "https:"
        );
      default:
        return false;
    }
  } catch {
    return false;
  }
}

async function upsertContent(
  ctx: MutationCtx,
  input: Exclude<
    Infer<typeof batch>,
    { table: "gameEntities" | "gameVersions" }
  >
) {
  if (input.table === "metaGuides") {
    for (const row of input.rows) {
      // biome-ignore lint/performance/noAwaitInLoops: repeated keys must see earlier writes.
      const existing = await ctx.db
        .query("metaGuides")
        .withIndex("by_resonator_source", (q) =>
          q.eq("resonatorSlug", row.resonatorSlug).eq("source", row.source)
        )
        .unique();
      if (existing) {
        await ctx.db.replace("metaGuides", existing._id, row);
      } else {
        await ctx.db.insert("metaGuides", row);
      }
    }
  } else if (input.table === "endgameCycles") {
    for (const row of input.rows) {
      // biome-ignore lint/performance/noAwaitInLoops: repeated keys must see earlier writes.
      const existing = await ctx.db
        .query("endgameCycles")
        .withIndex("by_mode_cycle", (q) =>
          q.eq("mode", row.mode).eq("cycleId", row.cycleId)
        )
        .unique();
      if (existing) {
        await ctx.db.replace("endgameCycles", existing._id, row);
      } else {
        await ctx.db.insert("endgameCycles", row);
      }
    }
  } else {
    for (const row of input.rows) {
      // biome-ignore lint/performance/noAwaitInLoops: repeated keys must see earlier writes.
      const existing = await ctx.db
        .query("banners")
        .withIndex("by_pool_start", (q) =>
          q.eq("cardPoolType", row.cardPoolType).eq("startsAt", row.startsAt)
        )
        .unique();
      if (existing) {
        await ctx.db.replace("banners", existing._id, row);
      } else {
        await ctx.db.insert("banners", row);
      }
    }
  }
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
            // Replaying the same bundle sends no manifest and must not erase it.
            ...(row.gameDataHash === existing.gameDataHash && {
              manifestUrl: existing.manifestUrl,
              manifestHash: existing.manifestHash,
            }),
            ...row,
            isActive: existing.isActive,
          });
        } else {
          await ctx.db.insert("gameVersions", { ...row, isActive: false });
        }
      }
    } else if (input.table === "gameEntities") {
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
    } else {
      await upsertContent(ctx, input);
    }
    return null;
  },
});

export const activation = v.object({ version: v.string() });

export const activate = internalMutation({
  args: activation,
  returns: v.boolean(),
  handler: async (ctx, { version }) => {
    const target = await ctx.db
      .query("gameVersions")
      .withIndex("by_version", (q) => q.eq("version", version))
      .unique();
    if (!target) {
      return false;
    }
    if (target.isActive) {
      return true;
    }
    const current = await activeRow(ctx);
    if (current) {
      await ctx.db.patch("gameVersions", current._id, { isActive: false });
    }
    await ctx.db.patch("gameVersions", target._id, { isActive: true });
    return true;
  },
});
