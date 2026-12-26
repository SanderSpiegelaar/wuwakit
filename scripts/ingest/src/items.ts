import { Data, Effect } from "effect";
import type { Entity } from "../../../packages/shared-types/src/generated/Entity";
import type { Item } from "../../../packages/shared-types/src/generated/Item";
import type { tables } from "./tables";

type Row<K extends keyof typeof tables> = (typeof tables)[K]["Type"];
type ReferenceTables = {
  [K in
    | "role_level/rolebreach"
    | "skill/skilllevel"
    | "skillTree/skilltree"
    | "weapon/weaponbreach"
    | "phantom/phantomquality"
    | "role/roleexpitem"
    | "weapon/weaponexpitem"
    | "phantom/phantomexpitem"
    | "compose/synthesisformula"]: readonly Row<K>[];
};

export function referencedItemIds(
  raw: ReferenceTables,
  yieldIds: Iterable<number>
) {
  const ids = new Set(yieldIds);
  const addCosts = (costs: readonly { Key: number }[]) => {
    for (const cost of costs) {
      ids.add(cost.Key);
    }
  };
  for (const row of raw["role_level/rolebreach"]) {
    addCosts(row.BreachConsume);
  }
  for (const row of raw["skill/skilllevel"]) {
    addCosts(row.Consume);
  }
  for (const row of raw["skillTree/skilltree"]) {
    addCosts(row.Consume);
  }
  const shellCredit = 2;
  for (const row of raw["phantom/phantomquality"]) {
    addCosts(row.IdentifyCost);
    if (row.IdentifyCoin > 0) {
      ids.add(shellCredit);
    }
  }
  for (const row of raw["weapon/weaponbreach"]) {
    addCosts(row.Consume);
    if (row.GoldConsume > 0) {
      ids.add(shellCredit);
    }
  }
  if (raw["weapon/weaponexpitem"].some((row) => row.Cost > 0)) {
    ids.add(shellCredit);
  }
  for (const row of raw["role/roleexpitem"]) {
    ids.add(row.Id);
  }
  for (const row of raw["weapon/weaponexpitem"]) {
    ids.add(row.Id);
  }
  for (const row of raw["phantom/phantomexpitem"]) {
    ids.add(row.ItemId);
  }
  for (const recipe of raw["compose/synthesisformula"]) {
    // Only three-to-one tier upgrades. Other recipes make consumables.
    const [input, ...rest] = recipe.ConsumeItems;
    if (input?.Count === 3 && rest.length === 0) {
      ids.add(recipe.ItemId);
      ids.add(input.ItemId);
    }
  }
  return ids;
}

export function catalogEntity(
  kind: "weapon" | "item",
  id: number,
  name: string,
  icon: string | undefined
): Entity {
  return {
    slug: `${kind}-${id}`,
    names: { en: name },
    assetKeys: icon?.trim() ? [`${kind}/${id}.webp`] : [],
    effects: [],
  };
}

export class MissingItemNames extends Data.TaggedError("MissingItemNames")<{
  ids: number[];
}> {}

// DATA-07 supplies acquisition once open-world and shop sources are classified.
export const normalizeItems = Effect.fnUntraced(function* (
  ids: ReadonlySet<number>,
  rows: readonly Row<"item/iteminfo">[],
  texts: ReadonlyMap<string, string>
) {
  const byId = new Map(rows.map((row) => [row.Id, row]));
  const items: Pick<Item, "id" | "entity">[] = [];
  const missingNames: number[] = [];
  const missingIcons: number[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    const name = row && texts.get(row.Name)?.trim();
    if (!(row && name)) {
      missingNames.push(id);
      continue;
    }
    const entity = catalogEntity("item", id, name, row.Icon);
    if (!entity.assetKeys.length) {
      missingIcons.push(id);
    }
    items.push({ id, entity });
  }
  if (missingNames.length) {
    return yield* new MissingItemNames({ ids: missingNames });
  }
  return { items, missingIcons };
});
