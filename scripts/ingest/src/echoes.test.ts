// Effect filesystem APIs are pinned to 4.2.2.
// @effect-diagnostics unstableApiUsage:off
import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { Effect, FileSystem, Result } from "effect";
import { expect, test } from "vitest";
import sample from "../samples/echoes/patch-4.0.json";
import { normalizeEchoes } from "./echoes";

const { rows } = sample;
const texts = new Map(Object.entries(sample.texts));
const { echoes, sonatas, echoTables, unsupported } = Effect.runSync(
  normalizeEchoes(rows, texts)
);
const main = (cost: number, level: number) =>
  echoTables.mainStats.find(
    (m) => m.rarityStars === 5 && m.cost === cost && m.level === level
  );

test("5-star curves preserve exact values and fixed second stats", () => {
  expect(main(4, 25)?.variable).toContainEqual({ key: "crit_rate", value: 22 });
  // The owner confirmed 41.8% in game on 2026-12-26 (patch 4.0), despite the wiki's 41.5%.
  expect(main(4, 25)?.variable).toContainEqual({ key: "def_pct", value: 41.8 });
  expect(main(3, 25)?.variable).toContainEqual({ key: "aero_dmg", value: 30 });
  expect(main(1, 25)?.fixed).toEqual({ key: "hp_flat", value: 2280 });
  expect(main(3, 25)?.fixed).toEqual({ key: "atk_flat", value: 100 });
  expect(main(4, 25)?.fixed).toEqual({ key: "atk_flat", value: 150 });
  expect(main(3, 11)?.variable).toContainEqual({
    key: "havoc_dmg",
    value: 16.56,
  });
});

test("EXP is per step, excluding the zero level", () => {
  for (const [stars, total] of [
    [5, 142_600],
    [4, 63_280],
  ] as const) {
    const costs = echoTables.costs.find((c) => c.rarityStars === stars);
    expect(costs?.expPerLevel).toHaveLength(stars * 5);
    expect(costs?.expPerLevel.reduce((a, b) => a + b)).toBe(total);
    expect(costs?.slotUnlockLevels).toEqual(
      [5, 10, 15, 20, 25].slice(0, stars)
    );
    expect(costs?.tunersPerTune).toBe(10);
    expect(costs?.shellCreditsPerTune).toBe(stars === 5 ? 2000 : 1000);
  }
});

test("one base ID covers every rarity and Phantom appearance", () => {
  const sovereign = echoes.filter((e) =>
    e.entity.names.en?.includes("False Sovereign")
  );
  expect(sovereign).toHaveLength(1);
  expect(sovereign[0]).toMatchObject({
    id: 6_000_121,
    cost: 4,
    sonataIds: [20],
    phantoms: [{ names: { en: "Phantom: The False Sovereign" } }],
  });
  expect(sovereign[0]?.hitsByRarity[4]?.[0]?.levels).toEqual([
    { multiplierPct: 49.2, flatPoints: 0 },
  ]);
  expect(sovereign[0]?.hitsByRarity[5]?.[0]).toMatchObject({
    id: 28_003_101,
    kind: { kind: "damage", element: "electro", category: "echo" },
    levels: [{ multiplierPct: 55.35, flatPoints: 0 }],
  });
  expect(echoes.some((e) => e.entity.names.en === "Jinhsi")).toBe(false);
  expect(sonatas.find((s) => s.id === 20)?.pieceThresholds).toEqual([3]);
  expect(sonatas.find((s) => s.id === 32)?.pieceThresholds).toEqual([1]);
  expect(sonatas.find((s) => s.id === 7)?.pieceThresholds).toEqual([2, 5]);
});

test("preserves flat damage and Outro scaling, flags unrepresentable settlements", () => {
  expect(
    echoes.find((e) => e.entity.names.en === "Snip Snap")?.hitsByRarity[5]?.[0]
      ?.levels
  ).toEqual([{ multiplierPct: 32, flatPoints: 64 }]);
  expect(
    echoes.find((e) => e.entity.names.en === "Mech Abomination")
      ?.hitsByRarity[5]?.[1]?.kind
  ).toMatchObject({ category: "outro" });
  expect([...unsupported.keys()]).toEqual([20_000_201, 20_002_302, 20_002_303]);
});

test("rejects orphan Phantoms and missing joins with typed failures", () => {
  for (const bad of [
    {
      ...rows,
      "phantom/phantomitem": rows["phantom/phantomitem"].filter(
        (i) => i.MonsterId !== 6_000_121
      ),
    },
    { ...rows, "damage/damage": [] },
    { ...rows, "phantom/phantomgrowth": [] },
    { ...rows, "phantom/phantomlevel": [] },
    {
      ...rows,
      "phantom/phantomquality": rows["phantom/phantomquality"].map((q) => ({
        ...q,
        SlotUnlockLevel: [5, 11],
      })),
    },
  ]) {
    const result = Effect.runSync(Effect.result(normalizeEchoes(bad, texts)));
    expect(Result.isFailure(result) && result.failure._tag).toBe("EchoError");
  }
});

interface Still {
  cost?: number;
  echo_name: string;
  level: number;
  main_stat?: { key: string; value: number };
  rarity?: number;
}

test("VIS Echo stills truncate exact percentages to tenths", async () => {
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
  const labelled = stills.filter((s) => s.main_stat);
  expect(labelled.length).toBeGreaterThan(0);
  for (const still of labelled) {
    // Tune hides rarity and cost. Match its labelled Echo Bag still by name.
    const bag = labelled.find(
      (s) => s.echo_name === still.echo_name && s.cost && s.rarity
    );
    const curve = echoTables.mainStats.find(
      (m) =>
        m.cost === (still.cost ?? bag?.cost) &&
        m.rarityStars === (still.rarity ?? bag?.rarity) &&
        m.level === still.level
    );
    const roll = curve?.variable.find((v) => v.key === still.main_stat?.key);
    expect.assert(roll, still.echo_name);
    expect(Math.trunc(roll.value * 10) / 10, still.echo_name).toBe(
      still.main_stat?.value
    );
  }
});
