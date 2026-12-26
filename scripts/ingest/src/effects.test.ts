import { Effect } from "effect";
import { expect, test } from "vitest";
import type { CombatEffect } from "../../../packages/shared-types/src/generated/CombatEffect";
import mortefi from "../content/kits/mortefi.json";
import data from "../samples/effects/rows.json";
import rows from "../samples/resonators/rows.json";
import { loadEffects, normalizeKits } from "./effects";
import { normalizeResonators } from "./resonators";

const names = new Map([
  ["RoleInfo_1306_Name", "Augusta"],
  ["RoleInfo_1204_Name", "Mortefi"],
  ["RoleInfo_1503_Name", "Verina"],
]);
const { resonators } = Effect.runSync(normalizeResonators(rows, names));
const kits = Effect.runSync(normalizeKits(resonators, data));
function kit(id: number) {
  const result = kits.find((r) => r.id === id);
  if (!result) {
    throw new Error(`Missing kit ${id}`);
  }
  return result;
}
function checklist(effects: CombatEffect[]) {
  const sources = new Set(
    effects.map(({ source }) =>
      "node" in source ? `${source.kind} ${source.node}` : source.kind
    )
  );
  for (const key of [
    "outro",
    "inherent_skill 1",
    "inherent_skill 2",
    ...Array.from({ length: 6 }, (_, i) => `resonance_chain ${i + 1}`),
  ]) {
    if (!sources.has(key)) {
      throw new Error(`Missing ${key}`);
    }
  }
}
test.each([1306, 1204, 1503])(
  "kit %i accounts for both Inherent Skills, Outro and S1–6",
  (id) => {
    const { effects } = kit(id).entity;
    checklist(effects);
    for (const kind of ["inherent_skill", "resonance_chain"]) {
      expect(() =>
        checklist(
          effects.filter(
            ({ source }) =>
              !(source.kind === kind && "node" in source && source.node === 1)
          )
        )
      ).toThrow(`Missing ${kind} 1`);
    }
  }
);
const find = (id: string) =>
  kits.flatMap((r) => r.entity.effects).find((e) => e.id === id);
test("resolves displayed units and Crown limits", () => {
  expect(find("augusta-crown")).toMatchObject({
    maxStacks: 1,
    maxStacksByNode: [
      { node: 1, maxStacks: 2 },
      { node: 6, maxStacks: 4 },
    ],
    effect: { stat: "electro_dmg", amount: { value: 15 } },
  });
  expect(find("mortefi-outro")).toMatchObject({
    target: "incoming",
    effect: {
      kind: "deepen",
      scope: { category: "heavy" },
      amountPct: { value: 38 },
    },
  });
  expect(find("verina-outro")).toMatchObject({
    target: "team",
    effect: {
      kind: "deepen",
      scope: { kind: "all" },
      amountPct: { value: 15 },
    },
  });
  expect(find("verina-gift")).toMatchObject({
    source: {
      kind: "inherent_skill",
      node: 1,
    },
  });
  expect(find("mortefi-vibrato")).toMatchObject({
    maxStacks: 50,
    effect: { amountPct: { value: 1.5 } },
  });
});
test("Augusta S3 selects base rows only, including the unpaired Dodge Counter", () => {
  const effect = find("augusta-multiplier")?.effect;
  if (effect?.kind !== "multiplier_increase") {
    throw new Error("Missing S3");
  }
  expect(effect.amountPct).toBe(25);
  const { hits } = kit(1306);
  const base = hits.filter((h) =>
    hits.some(
      (other) =>
        other.id === h.id + 100 &&
        other.kind.kind === "damage" &&
        other.kind.category === "heavy"
    )
  );
  expect(effect.hitIds.toSorted()).toEqual(
    [...base.map((h) => h.id), 1_306_720_001].toSorted()
  );
  expect(effect.hitIds).not.toContain(1_306_210_201);
});
test("extra hits reference real damage rows and preserve coordinated flags", () => {
  const hits = kit(1306).hits.filter((h) => h.id === 1_306_900_003);
  expect(hits).toEqual([
    {
      id: 1_306_900_003,
      kind: { kind: "damage", element: "electro", category: "heavy" },
      scalingStat: "atk",
      levels: [{ multiplierPct: 100, flatPoints: 0 }],
    },
  ]);
  expect(find("augusta-thunder-rage")?.effect).toMatchObject({
    hitId: hits[0]?.id,
    count: 2,
  });
  for (const [role, id] of [
    [1204, 1_204_020_010],
    [1503, 1_503_031_013],
  ] as const) {
    expect(kit(role).hits.find((h) => h.id === id)?.coordinated).toBe(true);
  }
  expect(find("mortefi-quartet")?.effect).toMatchObject({
    count: 4,
    damageReductionPct: 50,
  });
});
test.each([[], ["39%", "14"], ["38", "14"], ["38%"], ["38%", "14", "1"]])(
  "rejects changed parameters %s",
  (...params) => {
    const changed = structuredClone(data);
    const skills = changed["skill/skill"];
    const row = skills.find((r) => r.Id === 1_001_209);
    if (!row) {
      throw new Error("Missing sample");
    }
    if (params.length) {
      row.SkillDetailNum = params;
    } else {
      changed["skill/skill"] = skills.filter((r) => r !== row);
    }
    expect(() => Effect.runSync(normalizeKits(resonators, changed))).toThrow(
      "mortefi-outro"
    );
  }
);
test("rejects unknown fields, wrong units even if pinned, and unknown damage IDs", () => {
  const [entry] = mortefi;
  const decode = (content: unknown, params = ["38%", "14"]) =>
    Effect.runSync(loadEffects([content], () => params, []));
  expect(() => decode({ ...entry, typo: true })).toThrow("typo");
  expect(() =>
    decode({ ...entry, activation: { ...entry?.activation, typo: true } })
  ).toThrow("typo");
  const wrong = JSON.parse(JSON.stringify(entry).replace("38%", "38"));
  expect(() => decode(wrong, ["38", "14"])).toThrow("mortefi-outro");
  expect(() =>
    decode(
      mortefi.find((e) => e.id === "mortefi-skill-marcato"),
      ["2"]
    )
  ).toThrow("Missing damage hit");
});
