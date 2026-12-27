// biome-ignore-all lint/style/useFilenamingConvention: Convex derives the public gameData:activeVersion path from this filename.
import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import { doc } from "convex-helpers/validators";
import type { QueryCtx } from "./_generated/server";
import { query } from "./_generated/server";
import schema, {
  bannerRow,
  cycleRow,
  entityRow,
  guideRow,
  publicVersion,
} from "./schema";

export function activeRow(ctx: QueryCtx) {
  return ctx.db
    .query("gameVersions")
    .withIndex("by_active", (q) => q.eq("isActive", true))
    .unique();
}

export const activeVersion = query({
  args: {},
  returns: v.union(publicVersion, v.null()),
  handler: async (ctx) => {
    const row = await activeRow(ctx);
    if (!row) {
      return null;
    }
    const { version, manifestUrl, manifestHash, gameDataUrl, gameDataHash } =
      row;
    return { version, manifestUrl, manifestHash, gameDataUrl, gameDataHash };
  },
});

const entity = doc(schema, "gameEntities");

export const entityBySlug = query({
  args: { slug: v.string() },
  returns: v.union(entity, v.null()),
  handler: async (ctx, { slug }) => {
    const active = await activeRow(ctx);
    if (!active) {
      return null;
    }
    return ctx.db
      .query("gameEntities")
      .withIndex("by_slug", (q) =>
        q.eq("version", active.version).eq("slug", slug)
      )
      .unique();
  },
});

export const entitiesByKind = query({
  args: {
    kind: entityRow.fields.kind,
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(entity),
  handler: async (ctx, { kind, paginationOpts }) => {
    const active = await activeRow(ctx);
    if (!active) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    return ctx.db
      .query("gameEntities")
      .withIndex("by_version_kind_game_id", (q) =>
        q.eq("version", active.version).eq("kind", kind)
      )
      .paginate(paginationOpts);
  },
});

export const guidesByResonator = query({
  args: { resonatorSlug: v.string() },
  returns: v.array(guideRow),
  handler: async (ctx, { resonatorSlug }) => {
    const rows = await ctx.db
      .query("metaGuides")
      .withIndex("by_resonator_source", (q) =>
        q.eq("resonatorSlug", resonatorSlug)
      )
      .take(3);
    return rows.map(({ _id, _creationTime, ...guide }) => guide);
  },
});

// Floor both clocks to the minute for cache reuse. Server wall time is encoded as UTC.
// Intervals are [start, end). Follow the cursor even on empty pages until isDone.
const scheduleArgs = {
  now: v.object({ utc: v.number(), server: v.number() }),
  cursor: v.union(v.string(), v.null()),
};
const pageLimits = {
  numItems: 50,
  maximumRowsRead: 50,
  maximumBytesRead: 2 * 1024 * 1024,
};

export const activeCycles = query({
  args: { mode: cycleRow.fields.mode, ...scheduleArgs },
  returns: paginationResultValidator(cycleRow),
  handler: async (ctx, { mode, now, cursor }) => {
    const result = await ctx.db
      .query("endgameCycles")
      .withIndex("by_mode_active", (q) =>
        q.eq("mode", mode).gt("endsAt", Math.min(now.utc, now.server))
      )
      .paginate({ cursor, ...pageLimits });
    return {
      ...result,
      page: result.page
        .filter(
          (row) =>
            row.startsAt <= now[row.startsBasis] &&
            now[row.endsBasis] < row.endsAt
        )
        .map(({ _id, _creationTime, ...cycle }) => cycle),
    };
  },
});

export const bannersByPool = query({
  args: { cardPoolType: v.number(), ...scheduleArgs },
  returns: paginationResultValidator(
    v.object({ banner: bannerRow, current: v.boolean() })
  ),
  handler: async (ctx, { cardPoolType, now, cursor }) => {
    const result = await ctx.db
      .query("banners")
      .withIndex("by_pool_start", (q) =>
        q
          .eq("cardPoolType", cardPoolType)
          .lte("startsAt", Math.max(now.utc, now.server))
      )
      .order("desc")
      .paginate({ cursor, ...pageLimits });
    return {
      ...result,
      page: result.page
        .filter((row) => row.startsAt <= now[row.startsBasis])
        .map(({ _id, _creationTime, ...banner }) => ({
          banner,
          current: now[banner.endsBasis] < banner.endsAt,
        })),
    };
  },
});
