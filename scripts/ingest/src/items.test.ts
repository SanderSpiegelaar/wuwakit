import { Effect } from "effect";
import { expect, test } from "vitest";
import sample from "../samples/weapons/4.0.json";
import { normalizeItems, tierRecipes } from "./items";

const texts = new Map(Object.entries(sample.names));
test("synthesis recipes keep only single-input three-count recipes", () => {
  expect(
    tierRecipes([
      sample.recipe,
      {
        ...sample.recipe,
        ItemId: 7,
        ConsumeItems: [{ ItemId: 8, Count: 2 }],
      },
    ])
  ).toEqual([
    {
      inputItemId: 43_020_053,
      inputCountPerOutput: 3,
      outputItemId: 43_020_054,
    },
  ]);
});
test("normalizes Shell Credit with its icon", () => {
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
