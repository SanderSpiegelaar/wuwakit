import { Effect, Hash } from "effect";
import type { CombatEffect } from "../../../packages/shared-types/src/generated/CombatEffect";
import type { Echo } from "../../../packages/shared-types/src/generated/Echo";
import type { StatKey } from "../../../packages/shared-types/src/generated/StatKey";
import echoes from "../content/equipment/echoes.json";
import sonatas from "../content/equipment/sonatas.json";
import weapons from "../content/equipment/weapons.json";
import review from "../content/equipment-review.json";
import { KitError, loadEffects } from "./effects";
import type { tables } from "./tables";

type Row<K extends keyof typeof tables> = (typeof tables)[K]["Type"];
type Fetter = Row<"phantom/phantomfetter">;
interface EquipmentRows {
  "phantom/phantomfetter": readonly Fetter[];
  "phantom/phantomfettergroup": readonly Pick<
    Row<"phantom/phantomfettergroup">,
    "Id" | "FetterMap"
  >[];
  "phantom/phantomitem": readonly Pick<
    Row<"phantom/phantomitem">,
    "PhantomType" | "ParentMonsterId" | "MonsterId" | "SkillId"
  >[];
  "phantom/phantomskill": readonly Pick<
    Row<"phantom/phantomskill">,
    "PhantomSkillId" | "DescriptionEx" | "LevelDescStrArray"
  >[];
  "weapon/weaponconf": readonly Pick<
    Row<"weapon/weaponconf">,
    "ItemId" | "Desc" | "DescParams" | "IsShow"
  >[];
}
const invalid = (message: string) => new KitError({ message });
const pins: Record<string, { hash: number; parameters: number }> = review;
const weaponContent: Record<number, unknown> = weapons;
const echoContent: Record<number, unknown> = echoes;
const sonataContent: Record<number, unknown> = sonatas;
const slot = /\{(?<index>\d+)\}/gu;
const numbers = /\d+(?:\.\d+)?%?/gu;
const percentages = /\d+(?:\.\d+)?%/gu;
function render(text: string, values: readonly string[]) {
  return text
    .replace(slot, (token, index) => values[Number(index)] ?? token)
    .trim();
}

export const decisions: Record<number, string> = {
  2: "Freezing Frost: verify 10% × 3 versus 30% total. Leave unsupported.",
  4: "Molten Rift: use the text's 15s duration.",
  6: "Void Thunder: use the text's two stacks.",
  8: "Sierra Gale: use the text's 15s duration.",
  10: "Celestial Light: use the text's 15s duration.",
  12: "Havoc Eclipse: use the text's 7.5% × 4, confirmed in game. The parameters say 6% × 5.",
  18: "Lingering Tunes: use the text's four stacks of 5%. The unused 20% is the cap.",
  213: "Law of Harmony: use the text's four stacks. The text repeats the 4 for its refresh.",
  265: "Rite of Gilded Revelation: three stacks repeated for activation. Leave unsupported.",
  305: "Wishes of Quiet Snowfall: unused 1. Leave unsupported.",
  321: "Shadow of Shattered Dreams: unused 15%. Leave unsupported.",
  405: "Vow for Tomorrow: both states last 3s. Leave unsupported.",
};
export function differs(description: string, params: readonly string[]) {
  return (
    (render(description, params).match(numbers) ?? []).sort().join() !==
    [...params].sort().join()
  );
}

const stats = new Map<number, StatKey>([
  [22, "glacio_dmg"],
  [23, "fusion_dmg"],
  [24, "electro_dmg"],
  [25, "aero_dmg"],
  [26, "spectro_dmg"],
  [27, "havoc_dmg"],
  [35, "healing_bonus"],
  [11, "energy_regen"],
  [14, "skill_dmg"],
  [10_007, "atk_pct"],
  [10_002, "hp_pct"],
]);
function unsupported(
  id: string,
  source: CombatEffect["source"],
  text: string,
  reason: string
): CombatEffect[] {
  return [
    {
      id: `${id}-unsupported`,
      label: "Unsupported effect",
      source,
      target: "self",
      activation: { kind: "always" },
      maxStacks: 1,
      effect: { kind: "unsupported", text, reason },
    },
  ];
}
const checkReview = Effect.fnUntraced(function* (
  id: string,
  description: string | undefined,
  parameters: unknown
) {
  const pin = pins[id];
  if (
    !description?.trim() ||
    (pin &&
      (pin.hash !== Hash.string(description) ||
        pin.parameters !== Hash.string(JSON.stringify(parameters))))
  ) {
    return yield* invalid(`${id}: review English text and parameters`);
  }
  return description;
});
const fetterEffects = Effect.fnUntraced(function* (
  row: Fetter,
  pieces: number,
  texts: ReadonlyMap<string, string>
) {
  const { Id: id, EffectDescriptionParam: params, AddProp: props } = row;
  const key = `sonata-${id}`;
  const source = { kind: "sonata", pieces } as const;
  const description = yield* checkReview(
    key,
    texts.get(row.EffectDescription),
    [params, props]
  );
  if (
    !pins[key] ||
    differs(description, params) !== Object.hasOwn(decisions, id)
  ) {
    return yield* invalid(`${key}: review text/value decision`);
  }
  const text = render(description, params);
  const content = sonataContent[id];
  if (content) {
    if (props.length) {
      return yield* invalid(`${key}: unexpected AddProp`);
    }
    return yield* loadEffects(
      content,
      (table, n) => {
        if (n !== id) {
          return;
        }
        if (table === "phantom/phantomfetter") {
          return params;
        }
        if (table === "phantom/phantomfetter/text") {
          return description.match(percentages) ?? [];
        }
      },
      []
    );
  }
  if (!props.length) {
    return unsupported(
      key,
      source,
      text,
      decisions[id] ?? "Conditional Sonata bonus outside Phase 1 coverage."
    );
  }
  const [prop] = props;
  const stat = prop && stats.get(prop.Id);
  if (
    !prop ||
    props.length !== 1 ||
    !stat ||
    prop.IsRatio !== (prop.Id === 10_007 || prop.Id === 10_002)
  ) {
    return yield* invalid(`${key}: unmapped AddProp`);
  }
  const value = prop.IsRatio
    ? Math.round(prop.Value * 10_000) / 100
    : prop.Value / 100;
  if (
    value !== Number.parseFloat(params[0] ?? "") ||
    !params[0]?.endsWith("%")
  ) {
    return yield* invalid(`${key}: AddProp disagrees with percentage`);
  }
  return [
    {
      id: `${key}-${stat}`,
      label: text,
      source,
      target: "self",
      activation: { kind: "always" },
      maxStacks: 1,
      effect: { kind: "stat_bonus", stat, amount: { kind: "fixed", value } },
    },
  ] satisfies CombatEffect[];
});

const weaponsFor = Effect.fnUntraced(function* (
  rows: EquipmentRows,
  texts: ReadonlyMap<string, string>
) {
  const weaponEffects = new Map<number, CombatEffect[]>();
  for (const row of rows["weapon/weaponconf"]) {
    if (!row.IsShow) {
      continue;
    }
    const id = row.ItemId;
    const key = `weapon-${id}`;
    const vectors = row.DescParams.map((p) => p.ArrayString);
    const description = yield* checkReview(key, texts.get(row.Desc), vectors);
    // One slot per passive index, pin all five ranks including missing values.
    const ranks = vectors.map((p) => p.join("/"));
    const content = weaponContent[id];
    if (content && !pins[key]) {
      return yield* invalid(`${key}: missing review`);
    }
    const effects = content
      ? yield* loadEffects(
          content,
          (table, n) =>
            table === "weapon/weaponconf" && n === id ? ranks : undefined,
          []
        )
      : unsupported(
          key,
          { kind: "weapon" },
          render(
            description,
            vectors.map((p) => p[0] ?? "")
          ),
          "Weapon passive outside Phase 1 coverage (rank 1 shown)."
        );
    weaponEffects.set(id, effects);
  }
  return weaponEffects;
});
const sonatasFor = Effect.fnUntraced(function* (
  rows: EquipmentRows,
  texts: ReadonlyMap<string, string>
) {
  const sonataEffects = new Map<number, CombatEffect[]>();
  for (const group of rows["phantom/phantomfettergroup"]) {
    const effects: CombatEffect[] = [];
    for (const { Key, Value } of group.FetterMap) {
      const row = rows["phantom/phantomfetter"].find((r) => r.Id === Value);
      if (!row) {
        return yield* invalid(`Missing Sonata row ${Value}`);
      }
      const entries = yield* fetterEffects(row, Key, texts);
      if (
        entries.some(
          (e) => e.source.kind !== "sonata" || e.source.pieces !== Key
        )
      ) {
        return yield* invalid(`Review Sonata threshold ${Value}`);
      }
      effects.push(...entries);
    }
    sonataEffects.set(group.Id, effects);
  }
  return sonataEffects;
});
type EchoHits = readonly Pick<Echo, "id" | "hitsByRarity">[];
const echoesFor = Effect.fnUntraced(function* (
  catalog: EchoHits,
  rows: EquipmentRows,
  texts: ReadonlyMap<string, string>
) {
  const echoEffects = new Map<number, CombatEffect[]>();
  const skills = new Map<number, number>();
  for (const item of rows["phantom/phantomitem"]) {
    if (item.PhantomType !== 1 || item.ParentMonsterId !== 0) {
      continue;
    }
    const id = item.MonsterId;
    const key = `main_slot-${id}`;
    if (skills.has(id)) {
      if (skills.get(id) !== item.SkillId) {
        return yield* invalid(`${key}: skill varies by rarity`);
      }
      continue;
    }
    skills.set(id, item.SkillId);
    const row = rows["phantom/phantomskill"].find(
      (r) => r.PhantomSkillId === item.SkillId
    );
    if (!row) {
      return yield* invalid(`${key}: missing skill ${item.SkillId}`);
    }
    const vectors = row.LevelDescStrArray.map((p) => p.ArrayString);
    const description = yield* checkReview(
      key,
      texts.get(row.DescriptionEx),
      vectors
    );
    const [params] = vectors;
    if (!params) {
      return yield* invalid(`${key}: missing parameters`);
    }
    const content = echoContent[id];
    if (content && !pins[key]) {
      return yield* invalid(`${key}: missing review`);
    }
    const effects = content
      ? yield* loadEffects(
          content,
          (table, n) => {
            if (n !== item.SkillId) {
              return;
            }
            if (table === "phantom/phantomskill") {
              return params;
            }
            if (table === "phantom/phantomskill/text") {
              return description.match(percentages) ?? [];
            }
          },
          Object.values(
            catalog.find((e) => e.id === id)?.hitsByRarity ?? {}
          ).flat(),
          {
            28003102: {
              element: "electro",
              category: "echo",
              coordinated: false,
            },
          }
        )
      : unsupported(
          key,
          { kind: "main_slot" },
          render(description, vectors.at(-1) ?? params),
          "Echo skill outside Phase 1 bonus coverage (5-star values shown). Hit damage is catalogued separately."
        );
    echoEffects.set(id, effects);
  }
  return echoEffects;
});

export const normalizeEquipmentEffects = Effect.fnUntraced(function* (
  catalog: EchoHits,
  rows: EquipmentRows,
  texts: ReadonlyMap<string, string>
) {
  return {
    weapons: yield* weaponsFor(rows, texts),
    sonatas: yield* sonatasFor(rows, texts),
    echoes: yield* echoesFor(catalog, rows, texts),
  };
});
