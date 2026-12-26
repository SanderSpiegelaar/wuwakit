import { Effect } from "effect";
import { expect, test } from "vitest";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import golden from "../../../tests/golden/bundle/valid.json";
import { materialIds } from "./bundle";
import { checkRows, compareBundles, serialize } from "./bundle-check";

function fixture() {
  const value: unknown = structuredClone(golden);
  return value as GameDataBundle;
}

test("sorting unordered records preserves the checked golden bundle's ordered hits", () => {
  const bundle = fixture();
  bundle.entities.items.reverse();
  bundle.entities.resonators.reverse();
  expect(serialize(bundle)).toBe(serialize(fixture()));
  const sorted = JSON.parse(serialize(bundle)) as GameDataBundle;
  for (const scenario of fixture().scenarios) {
    expect(sorted.scenarios).toContainEqual(scenario);
  }
  Effect.runSync(checkRows(bundle, serialize(bundle)));
});

test("only explicitly listed kind and ID pairs may disappear", () => {
  const before = fixture();
  const after = fixture();
  after.entities.items.shift();
  const key = "items:6";
  expect(() =>
    Effect.runSync(compareBundles(before, after, ["weapons:6"]))
  ).toThrow(key);
  const changes = Effect.runSync(compareBundles(before, after, [key]));
  expect(changes.entities.removed).toEqual([key]);
});

test("a multiplier and price change retain their hit and target identities", () => {
  const before = fixture();
  const after = fixture();
  const hit = after.entities.resonators[0]?.hits[0]?.levels[0];
  const [step] = after.upgradeCosts.steps;
  if (!(hit && step)) {
    throw new Error("Missing golden hit or cost");
  }
  hit.multiplierPct += 1;
  step.shellCredits += 1;
  const changes = Effect.runSync(compareBundles(before, after, []));
  expect(changes.multipliers.changed).toHaveLength(1);
  expect(changes.costs.changed).toHaveLength(1);
  expect(changes.entities.changed).toHaveLength(1);
});

test.each([
  "https://example.org/raw",
  "WutheringWaves_Data",
  "wuthering-waves-optimizer",
])("rejects leaked source %s", (value) => {
  const bundle = fixture();
  for (const item of bundle.entities.items) {
    item.entity.names.en = value;
  }
  expect(() => Effect.runSync(checkRows(bundle, serialize(bundle)))).toThrow(
    "Repository or URL"
  );
});

test("only normalized costs and sourced drops contribute item IDs", () => {
  const bundle = fixture();
  const ids = materialIds(
    bundle.upgradeCosts,
    bundle.echoTables.costs,
    bundle.yields
  );
  expect(ids.has(88)).toBe(false);
  for (const item of bundle.entities.items) {
    expect(ids.has(item.id)).toBe(true);
  }
  for (const activity of bundle.yields) {
    for (const drop of activity.drops) {
      drop.source = "uncredited";
    }
  }
  expect(() => Effect.runSync(checkRows(bundle, serialize(bundle)))).toThrow(
    "Unknown source"
  );
});
