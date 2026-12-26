// Effect filesystem APIs are pinned to 4.2.2.
// @effect-diagnostics unstableApiUsage:off
import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { Effect, FileSystem, Result } from "effect";
import { expect, test } from "vitest";
import notice from "../samples/substats/kuro-ko.json";
import rows from "../samples/substats/phantomsubproperty.json";
import credits from "../sources.json";
import { substatTiers } from "./substats";

const tiers = Effect.runSync(substatTiers(rows));
const ofRarity = (stars: number) =>
  tiers.filter((t) => t.rarityStars === stars);

// Stat names in Kuro's Korean notice.
const korean: Record<string, string> = {
  hp_flat: "고정 HP",
  atk_flat: "고정 공격력",
  def_flat: "고정 방어력",
  hp_pct: "HP 보너스",
  atk_pct: "공격력 보너스",
  def_pct: "방어력 보너스",
  crit_rate: "크리티컬",
  crit_dmg: "크리티컬 피해",
  energy_regen: "공명 효율",
  basic_dmg: "일반 공격 피해 보너스",
  heavy_dmg: "강공격 피해 보너스",
  skill_dmg: "공명 스킬 피해 보너스",
  liberation_dmg: "공명 해방 피해 보너스",
};

test("5-star values and odds equal Kuro's Korean notice", () => {
  const published = new Map(Object.entries(notice.tiers));
  expect(ofRarity(5)).toHaveLength(published.size);
  for (const { key, values, odds } of ofRarity(5)) {
    expect.assert(odds, key);
    expect(odds).toMatchObject({ source: "kuro", confirmed: true });
    expect(credits).toHaveProperty(odds.source);
    expect(odds.weights.reduce((a, b) => a + b)).toBeCloseTo(1, 12);
    const rounded = odds.weights.map((w) => Number((w * 100).toFixed(4)));
    expect(
      values.map((v, i) => [v, rounded[i]]),
      key
    ).toEqual(published.get(korean[key] ?? ""));
  }
});

test("an empty 5-star Echo has 96 outcomes for its next tune", () => {
  const counts = ofRarity(5).map((t) => t.values.length);
  expect(counts.filter((n) => n === 8)).toHaveLength(11);
  expect(counts.filter((n) => n === 4)).toHaveLength(2);
  expect(counts.reduce((a, b) => a + b)).toBe(96);
});

test("rarity 3 and 4 have values without odds, and rarity 2 has no row", () => {
  const values = ofRarity(5).map((t) => [t.key, t.values]);
  for (const stars of [3, 4]) {
    expect(ofRarity(stars).map((t) => [t.key, t.values])).toEqual(values);
    expect(ofRarity(stars).some((t) => "odds" in t)).toBe(false);
  }
  expect(tiers).toHaveLength(39);
});

test.each([
  ["an unknown stat", [...rows, { ...rows[0], PropId: 35 }], "35:1"],
  [
    "a changed base value",
    rows.map((r) => (r.Id === 11 ? { ...r, SubStandardProperty: 600 } : r)),
    "8:1 with base 600",
  ],
  ["a missing stat", rows.filter((r) => r.PropId !== 19), "liberation_dmg"],
] as const)("fails on %s", (_, input, message) => {
  const result = Effect.runSync(
    Effect.result(substatTiers(input as typeof rows))
  );
  expect.assert(Result.isFailure(result));
  expect(result.failure).toMatchObject({
    _tag: "SubstatError",
    message: expect.stringContaining(message),
  });
});

interface Still {
  rarity?: number;
  substats?: { key: string; value: number }[];
}

test("every substat on the owner's labelled stills is a legal tier", async () => {
  const stills = await Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = "fixtures/golden";
      const files = yield* fs.readDirectory(root, { recursive: true });
      return yield* Effect.forEach(
        files.filter((f) => f.endsWith(".expected.json")),
        (f) =>
          fs
            .readFileString(`${root}/${f}`)
            .pipe(Effect.map((body): Still => JSON.parse(body)))
      );
    }).pipe(Effect.provide(NodeFileSystem.layer))
  );
  // Tune screens hide rarity. All labelled Echoes that show it are 5-star.
  const rolls = stills.flatMap((s) =>
    (s.substats ?? []).map((roll) => ({ ...roll, rarity: s.rarity ?? 5 }))
  );
  expect(rolls.length).toBeGreaterThan(0);
  for (const { key, value, rarity } of rolls) {
    const tier = tiers.find((t) => t.key === key && t.rarityStars === rarity);
    expect(tier?.values, `${key} ${value}`).toContain(value);
  }
});
