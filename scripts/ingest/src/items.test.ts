import { Effect } from "effect";
import { expect, test } from "vitest";
import sample from "../samples/weapons/4.0.json";
import { normalizeItems, referencedItemIds } from "./items";

const texts = new Map(Object.entries(sample.names));
test("only referenced inputs, outputs, costs and yields become items", () => {
  const ids = referencedItemIds(
    {
      "role_level/rolebreach": [],
      "skill/skilllevel": [],
      "skillTree/skilltree": [],
      "weapon/weaponbreach": [],
      "phantom/phantomquality": [],
      "role/roleexpitem": [],
      "weapon/weaponexpitem": [{ Id: 43_020_001, BasicExp: 1000, Cost: 400 }],
      "phantom/phantomexpitem": [],
      "compose/synthesisformula": [
        sample.recipe,
        {
          ...sample.recipe,
          ItemId: 7,
          ConsumeItems: [{ ItemId: 8, Count: 2 }],
        },
      ],
    },
    [99]
  );
  expect(ids).toEqual(new Set([2, 99, 43_020_001, 43_020_053, 43_020_054]));
  const { items } = Effect.runSync(
    normalizeItems(new Set([2]), sample.items, texts)
  );
  expect(items).toMatchObject([
    {
      id: 2,
      entity: { names: { en: "Shell Credit" }, assetKeys: ["item/2.webp"] },
    },
  ]);
});
test("reports all missing IDs and blank translations together", () => {
  expect(
    Effect.runSync(
      Effect.flip(
        normalizeItems(
          new Set([2, 99]),
          sample.items,
          new Map([["ItemInfo_2_Name", " "]])
        )
      )
    )
  ).toMatchObject({ _tag: "MissingItemNames", ids: [2, 99] });
});
