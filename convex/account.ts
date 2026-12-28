import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import type { Infer, Validator } from "convex/values";
import { ConvexError, compareValues, v } from "convex/values";
import { validate } from "convex-helpers/validators";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { requireUserId } from "./auth";
import { currentDevice } from "./devices";
import { activeRow } from "./gameData";
import { conveneCoverage, convenePull, materialBalance } from "./schema";
import {
  checkInventory,
  echoItem,
  echoSlot,
  overfillsOwner,
  resonatorState,
  uint,
  weaponItem,
} from "./wos";

type Item = Infer<typeof echoItem | typeof weaponItem | typeof resonatorState>;

export function accountRow<T extends Item>(userId: string, item: T) {
  return { ...item, userId, updatedAt: Date.now() };
}

function recordOnly<
  T extends Item | Infer<typeof convenePull | typeof conveneCoverage>,
>({
  _id,
  _creationTime,
  userId,
  updatedAt,
  ...record
}: T & {
  _id: string;
  _creationTime: number;
  userId: string;
  updatedAt?: number;
}) {
  return record;
}

type InventoryTable = "echoes" | "weapons" | "resonators";

function itemTable(item: Item): InventoryTable {
  if ("resonatorId" in item) {
    return "resonators";
  }
  return "echoId" in item ? "echoes" : "weapons";
}

export async function writeItem(
  ctx: MutationCtx,
  userId: string,
  item: Item,
  previous?: Id<InventoryTable>
) {
  const row = accountRow(userId, item);
  if (previous) {
    await ctx.db.replace(previous, row);
  } else {
    await ctx.db.insert(itemTable(item), row);
  }
}

export const IMPORT_LIMIT = 500;

function records<T extends Item>(
  table: InventoryTable,
  validator: Validator<T, "required", string>,
  entries: unknown[]
): T[] {
  return entries.map((entry, index) => {
    if (!validate(validator, entry)) {
      throw new ConvexError({
        code: "INVALID_RECORD",
        table,
        index,
        reason: "INVALID_FIELD",
      });
    }
    return entry;
  });
}

function reviewedEcho(row: Infer<typeof echoItem>) {
  const { fingerprint: _fingerprint, ...echo } = row;
  return echo;
}

function checkReviewed(
  expected: Item[],
  affected: (Doc<InventoryTable> | undefined)[]
) {
  const reviewed = new Map(
    expected.map((item) => [
      "instanceId" in item ? item.instanceId : item.resonatorId,
      item,
    ])
  );
  for (const row of affected) {
    if (!row) {
      continue;
    }
    const key = "instanceId" in row ? row.instanceId : row.resonatorId;
    const item =
      "echoId" in row ? reviewedEcho(recordOnly(row)) : recordOnly(row);
    if (compareValues(item, reviewed.get(key)) !== 0) {
      throw new ConvexError({ code: "CONFLICT" });
    }
    reviewed.delete(key);
  }
  if (reviewed.size) {
    throw new ConvexError({ code: "CONFLICT" });
  }
}

export async function saveImport(
  ctx: MutationCtx,
  userId: string,
  input: Record<InventoryTable, unknown[]> & { reviewed: Item[] }
) {
  if (await currentDevice(ctx, userId)) {
    throw new ConvexError({ code: "DEVICE_PAIRED" });
  }
  if (
    input.echoes.length + input.weapons.length + input.resonators.length >
    IMPORT_LIMIT
  ) {
    throw new ConvexError({ code: "TOO_MANY_RECORDS" });
  }
  const echoes = records("echoes", echoItem, input.echoes);
  const weapons = records("weapons", weaponItem, input.weapons);
  const resonators = records("resonators", resonatorState, input.resonators);
  const claims = checkInventory({ echoes, weapons, resonators });
  if (claims.reason) {
    throw new ConvexError({ code: "INVALID_RECORD", ...claims });
  }

  const [oldEchoes, oldWeapons, oldResonators] = await Promise.all([
    ctx.db
      .query("echoes")
      .withIndex("by_user_instance", (q) => q.eq("userId", userId))
      .collect(),
    ctx.db
      .query("weapons")
      .withIndex("by_user_instance", (q) => q.eq("userId", userId))
      .collect(),
    ctx.db
      .query("resonators")
      .withIndex("by_user_resonator", (q) => q.eq("userId", userId))
      .collect(),
  ]);
  const { ids, slots, owners } = claims;
  const existing = new Map(
    [...oldEchoes, ...oldWeapons].map((row) => [row.instanceId, row])
  );
  const roster = new Map(oldResonators.map((row) => [row.resonatorId, row]));
  for (const [table, items] of [
    ["echoes", echoes],
    ["weapons", weapons],
  ] as const) {
    const index = items.findIndex((item) => {
      const row = existing.get(item.instanceId);
      return row && itemTable(row) !== table;
    });
    if (index >= 0) {
      throw new ConvexError({
        code: "INVALID_RECORD",
        table,
        index,
        reason: "DUPLICATE_INSTANCE_ID",
      });
    }
  }
  // Check exactly the rows the player saw, including implicit displacements.
  const touched = [...echoes, ...weapons, ...resonators];
  const displacedEchoes = oldEchoes.filter((row) => {
    const slot = echoSlot(row);
    return !ids.has(row.instanceId) && slot !== undefined && slots.has(slot);
  });
  const displacedWeapons = oldWeapons.filter(
    (row) =>
      !ids.has(row.instanceId) &&
      typeof row.equippedBy === "number" &&
      owners.has(row.equippedBy)
  );
  const previous = (item: Item) =>
    "instanceId" in item
      ? existing.get(item.instanceId)
      : roster.get(item.resonatorId);
  const affected = [
    ...touched.map(previous),
    ...displacedEchoes,
    ...displacedWeapons,
  ];
  checkReviewed(input.reviewed, affected);
  const displaced = new Set(displacedEchoes);
  const retained = oldEchoes.filter(
    (row) => !(ids.has(row.instanceId) || displaced.has(row))
  );
  if (overfillsOwner(oldEchoes, [...retained, ...echoes])) {
    throw new ConvexError({ code: "CONFLICT" });
  }
  const writes: Promise<void>[] = [];
  for (const row of displacedEchoes) {
    writes.push(
      ctx.db.patch(row._id, {
        equippedBy: undefined,
        equippedSlot: undefined,
        updatedAt: Date.now(),
      })
    );
  }
  for (const row of displacedWeapons) {
    writes.push(
      ctx.db.patch(row._id, { equippedBy: undefined, updatedAt: Date.now() })
    );
  }
  for (const item of touched) {
    const row = previous(item);
    if (!row || compareValues(recordOnly(row), item) !== 0) {
      writes.push(writeItem(ctx, userId, item, row?._id));
    }
  }
  await Promise.all(writes);
  return writes.length;
}

export const applyImport = mutation({
  // Check each element in the handler so malformed records also get an index.
  args: {
    reviewed: v.array(v.union(echoItem, weaponItem, resonatorState)),
    echoes: v.array(v.any()),
    weapons: v.array(v.any()),
    resonators: v.array(v.any()),
  },
  returns: v.number(),
  handler: async (ctx, input) =>
    saveImport(ctx, await requireUserId(ctx), input),
});

function patchItem(ctx: QueryCtx, version: string, itemId: number) {
  return ctx.db
    .query("gameEntities")
    .withIndex("by_version_kind_game_id", (q) =>
      q.eq("version", version).eq("kind", "item").eq("gameId", itemId)
    )
    .unique();
}

export const setMaterial = mutation({
  args: { itemId: v.number(), quantity: v.union(v.number(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { itemId, quantity }) => {
    const userId = await requireUserId(ctx);
    if (!uint(itemId, 0xff_ff_ff_ff, 1)) {
      throw new ConvexError({ code: "INVALID_ITEM_ID" });
    }
    const row = await ctx.db
      .query("materials")
      .withIndex("by_user_item", (q) =>
        q.eq("userId", userId).eq("itemId", itemId)
      )
      .unique();
    // A player can still clear an item removed by a later patch.
    if (quantity === null) {
      if (row) {
        await ctx.db.delete(row._id);
      }
      return;
    }
    if (!uint(quantity, Number.MAX_SAFE_INTEGER)) {
      throw new ConvexError({ code: "INVALID_QUANTITY" });
    }
    const active = await activeRow(ctx);
    if (!(active && (await patchItem(ctx, active.version, itemId)))) {
      throw new ConvexError({ code: "UNKNOWN_ITEM" });
    }
    const balance = { quantity, updatedAt: Date.now() };
    if (row) {
      await ctx.db.patch(row._id, balance);
    } else {
      await ctx.db.insert("materials", { userId, itemId, ...balance });
    }
  },
});

export const listMaterials = query({
  args: {},
  returns: v.array(materialBalance),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const active = await activeRow(ctx);
    if (!active) {
      return [];
    }
    const rows = await ctx.db
      .query("materials")
      .withIndex("by_user_item", (q) => q.eq("userId", userId))
      .collect();
    const balances = await Promise.all(
      rows.map(async ({ itemId, quantity }) =>
        (await patchItem(ctx, active.version, itemId))
          ? [{ itemId, quantity }]
          : []
      )
    );
    return balances.flat();
  },
});

const args = { paginationOpts: paginationOptsValidator };

export const listEchoes = query({
  args,
  returns: paginationResultValidator(echoItem),
  handler: async (ctx, { paginationOpts }) => {
    const userId = await requireUserId(ctx);
    return echoPage(ctx, userId, paginationOpts);
  },
});

export async function echoPage(
  ctx: QueryCtx,
  userId: string,
  paginationOpts: Infer<typeof paginationOptsValidator>
) {
  const result = await ctx.db
    .query("echoes")
    .withIndex("by_user_instance", (q) => q.eq("userId", userId))
    .paginate(paginationOpts);
  return {
    ...result,
    page: result.page.map((row) => reviewedEcho(recordOnly(row))),
  };
}

export const listWeapons = query({
  args,
  returns: paginationResultValidator(weaponItem),
  handler: async (ctx, { paginationOpts }) => {
    const userId = await requireUserId(ctx);
    const result = await ctx.db
      .query("weapons")
      .withIndex("by_user_instance", (q) => q.eq("userId", userId))
      .paginate(paginationOpts);
    return { ...result, page: result.page.map(recordOnly) };
  },
});

export const listResonators = query({
  args,
  returns: paginationResultValidator(resonatorState),
  handler: async (ctx, { paginationOpts }) => {
    const userId = await requireUserId(ctx);
    const result = await ctx.db
      .query("resonators")
      .withIndex("by_user_resonator", (q) => q.eq("userId", userId))
      .paginate(paginationOpts);
    return { ...result, page: result.page.map(recordOnly) };
  },
});

export const listPulls = query({
  args: { ...args, cardPoolType: v.number() },
  returns: paginationResultValidator(convenePull),
  handler: async (ctx, { paginationOpts, cardPoolType }) => {
    const userId = await requireUserId(ctx);
    const result = await ctx.db
      .query("convenePulls")
      .withIndex("by_user_pool", (q) =>
        q.eq("userId", userId).eq("cardPoolType", cardPoolType)
      )
      .paginate(paginationOpts);
    return { ...result, page: result.page.map(recordOnly) };
  },
});

export const listCoverage = query({
  args: {},
  returns: v.array(conveneCoverage),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const rows = await ctx.db
      .query("conveneCoverage")
      .withIndex("by_user_pool", (q) => q.eq("userId", userId))
      .take(256);
    return rows.map(recordOnly);
  },
});
