// biome-ignore-all lint/style/useFilenamingConvention: Convex derives the public gameData:activeVersion path from this filename.
import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import { doc } from "convex-helpers/validators";
import type { QueryCtx } from "./_generated/server";
import { query } from "./_generated/server";
import schema, { entityRow, publicVersion } from "./schema";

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
