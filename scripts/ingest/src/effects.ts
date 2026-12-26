import { Data, Effect, Hash, Predicate, Schema, SchemaGetter } from "effect";
import type { CombatEffect } from "../../../packages/shared-types/src/generated/CombatEffect";
import type { Hit } from "../../../packages/shared-types/src/generated/Hit";
import type { Resonator } from "../../../packages/shared-types/src/generated/Resonator";
import review from "../content/kit-review.json";
import augusta from "../content/kits/augusta.json";
import mortefi from "../content/kits/mortefi.json";
import verina from "../content/kits/verina.json";
import type { ResonatorTables } from "./resonators";

export class KitError extends Data.TaggedError("KitError")<{
  message: string;
}> {}
const invalid = (message: string) => new KitError({ message });
const text = Schema.NonEmptyString.check(Schema.isTrimmed());
const index = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const positive = Schema.Int.check(Schema.isGreaterThan(0));
const node = Schema.Literals([1, 2, 3, 4, 5, 6]);
const source = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("resonance_chain"), node }),
  Schema.Struct({
    kind: Schema.Literal("inherent_skill"),
    node: Schema.Literals([1, 2]),
  }),
  Schema.Struct({ kind: Schema.Literal("kit") }),
  Schema.Struct({ kind: Schema.Literal("outro") }),
  Schema.Struct({ kind: Schema.Literal("weapon") }),
  Schema.Struct({
    kind: Schema.Literal("sonata"),
    pieces: Schema.Literals([1, 2, 3, 5]),
  }),
  Schema.Struct({ kind: Schema.Literal("main_slot") }),
]);
const activation = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("always") }),
  Schema.Struct({
    kind: Schema.Literal("conditional"),
    condition: text,
    defaultStacks: index,
  }),
]);
const reference = Schema.Struct({
  table: text,
  row: positive,
  index,
  expected: Schema.NonEmptyArray(Schema.String),
});
type Lookup = (table: string, row: number) => readonly string[] | undefined;
const percentPattern = /^-?\d+(?:\.\d+)?%$/u;
const numberPattern = /^-?\d+(?:\.\d+)?$/u;

type HitPins = Record<
  number,
  { element: string; category: string; coordinated: boolean }
>;
function effectSchema(lookup: Lookup, hits: readonly Hit[], pins?: HitPins) {
  // Pin the full parameter vector so an insertion or a changed duration also requires review.
  const checked = reference.check(
    Schema.makeFilter(({ table, row, index: i, expected }) => {
      const actual = lookup(table, row);
      return (
        (Array.isArray(actual) &&
          actual.length === expected.length &&
          expected[i] !== undefined &&
          expected.every((v, j) => v === actual[j])) ||
        `Changed or missing ${table} row ${row}[${i}]`
      );
    })
  );
  const value = (pattern: RegExp) =>
    checked
      .check(
        Schema.makeFilter(
          (r) =>
            pattern.test(r.expected[r.index] ?? "") || "Wrong parameter unit"
        )
      )
      .pipe(
        Schema.decodeTo(Schema.Finite, {
          decode: SchemaGetter.transform((r) =>
            Number.parseFloat(r.expected[r.index] ?? "")
          ),
          encode: SchemaGetter.forbiddenEncoding,
        })
      );
  const pct = value(percentPattern);
  const count = Schema.Union([positive, value(numberPattern)]).check(
    Schema.isInt(),
    Schema.isGreaterThan(0)
  );
  const stacks = count.check(Schema.isLessThanOrEqualTo(65_535));
  const amount = (unit: typeof pct) =>
    Schema.Union([
      Schema.Struct({ kind: Schema.Literal("fixed"), value: unit }),
      Schema.Struct({ kind: Schema.Literal("passive"), index }),
    ]);
  const hitId = positive.check(
    Schema.makeFilter((id) => {
      const hit = hits.find((h) => h.id === id);
      if (hit?.kind.kind !== "damage") {
        return `Missing damage hit ${id}`;
      }
      if (!pins) {
        return true;
      }
      const pin = pins[id];
      return (
        (pin?.element === hit.kind.element &&
          pin.category === hit.kind.category &&
          pin.coordinated === (hit.coordinated ?? false)) ||
        `Review damage hit ${id}`
      );
    })
  );
  const hitIds = Schema.mutable(Schema.Array(hitId)).check(
    Schema.isMinLength(1),
    Schema.isUnique()
  );
  const scope = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("all") }),
    Schema.Struct({ kind: Schema.Literal("coordinated") }),
    Schema.Struct({
      kind: Schema.Literal("category"),
      category: Schema.Literals([
        "basic",
        "heavy",
        "liberation",
        "intro",
        "skill",
        "echo",
        "outro",
        "tune_rupture",
        "hack",
        "tune_concord",
      ]),
    }),
    Schema.Struct({ kind: Schema.Literal("hits"), hitIds }),
  ]);
  const effect = Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("stat_bonus"),
      stat: Schema.Literals(["hp_flat", "atk_flat", "def_flat"]),
      amount: amount(value(numberPattern)),
    }),
    Schema.Struct({
      kind: Schema.Literal("stat_bonus"),
      stat: Schema.Literals([
        "hp_pct",
        "atk_pct",
        "def_pct",
        "crit_rate",
        "crit_dmg",
        "energy_regen",
        "basic_dmg",
        "heavy_dmg",
        "skill_dmg",
        "liberation_dmg",
        "healing_bonus",
        "glacio_dmg",
        "fusion_dmg",
        "electro_dmg",
        "aero_dmg",
        "spectro_dmg",
        "havoc_dmg",
      ]),
      amount: amount(pct),
    }),
    Schema.Struct({
      kind: Schema.Literals(["damage_bonus", "deepen", "def_ignore"]),
      scope,
      amountPct: amount(pct),
    }),
    Schema.Struct({
      kind: Schema.Literals(["multiplier_increase", "crit_dmg"]),
      hitIds,
      amountPct: pct,
    }),
    Schema.Struct({
      kind: Schema.Literal("crit_overflow"),
      thresholdPct: pct,
      stepPct: pct,
      critDmgPerStepPct: pct,
      capPct: pct,
    }),
    Schema.Struct({
      kind: Schema.Literal("extra_hits"),
      hitId,
      count,
      damageReductionPct: Schema.Union([Schema.Literal(0), pct]),
    }),
    Schema.Struct({ kind: Schema.Literal("unsupported"), text, reason: text }),
  ]);
  return Schema.Struct({
    id: text,
    label: text,
    source,
    target: Schema.Literals(["self", "team", "incoming", "active"]),
    maxStacks: stacks,
    maxStacksByNode: Schema.optionalKey(
      Schema.mutable(Schema.Array(Schema.Struct({ node, maxStacks: stacks })))
    ),
    activation,
    effect,
    requires: Schema.optionalKey(Schema.Array(checked)),
  });
}

export const loadEffects = Effect.fnUntraced(function* (
  content: unknown,
  lookup: Lookup,
  hits: readonly Hit[],
  pins?: HitPins
) {
  const entries = yield* Schema.decodeUnknownEffect(
    Schema.NonEmptyArray(Schema.Unknown)
  )(content).pipe(Effect.mapError((e) => invalid(e.message)));
  const decode = Schema.decodeUnknownEffect(effectSchema(lookup, hits, pins), {
    onExcessProperty: "error",
  });
  const effects: CombatEffect[] = [];
  for (const [i, input] of entries.entries()) {
    const id = Predicate.isObject(input) ? input.id : undefined;
    const { requires, ...entry } = yield* decode(input).pipe(
      Effect.mapError((e) => invalid(`${id ?? i}: ${e.message}`))
    );
    const { effect } = entry;
    const amount = "amount" in effect ? effect.amount : undefined;
    const value = "amountPct" in effect ? effect.amountPct : amount;
    if (
      typeof value === "object" &&
      value.kind === "passive" &&
      !requires?.some((r) => r.index === value.index)
    ) {
      return yield* invalid(
        `${entry.id}: passive index ${value.index} needs a pinned requires reference`
      );
    }
    if (effects.some((e) => e.id === entry.id)) {
      return yield* invalid(`${entry.id}: duplicate effect`);
    }
    effects.push(entry);
  }
  return effects;
});

interface KitTables {
  "damage/damage": ResonatorTables["damage/damage"];
  "resonate_chain/resonantchain": readonly Pick<
    ResonatorTables["resonate_chain/resonantchain"][number],
    "Id" | "AttributesDescriptionParams" | "AttributesDescription"
  >[];
  "skill/skill": readonly Pick<
    ResonatorTables["skill/skill"][number],
    "Id" | "SkillDetailNum" | "SkillDescribe" | "DamageList"
  >[];
}
interface RowPin {
  damageList?: number[];
  effect: string;
  hash: number;
  row: number;
}
const kits = new Map<
  number,
  { content: unknown; pins: { skills: RowPin[]; chains: RowPin[] } }
>([
  [1306, { content: augusta, pins: review.augusta }],
  [1204, { content: mortefi, pins: review.mortefi }],
  [1503, { content: verina, pins: review.verina }],
]);
const thunderRage = Effect.fnUntraced(function* (tables: KitTables) {
  const id = 1_306_900_003;
  const row = tables["damage/damage"].find((r) => r.Id === id);
  if (
    row?.Type !== 1 ||
    row.CalculateType !== 0 ||
    row.FormulaType !== 0 ||
    row.Element !== 3 ||
    row.RelatedProperty !== 7 ||
    row.SubType.length !== 0 ||
    row.RateLv.length !== 1 ||
    row.RateLv[0] !== 10_000
  ) {
    return yield* invalid(
      `augusta-thunder-rage: expected 100% ATK Electro Heavy damage at ${id}`
    );
  }
  return {
    id,
    kind: { kind: "damage", element: "electro", category: "heavy" },
    scalingStat: "atk",
    levels: [{ multiplierPct: row.RateLv[0] / 100, flatPoints: 0 }],
  } satisfies Hit;
});

export const normalizeKits = Effect.fnUntraced(function* (
  resonators: readonly Resonator[],
  tables: KitTables,
  texts: ReadonlyMap<string, string>
) {
  const lookup: Lookup = (table, row) => {
    if (table === "skill/skill") {
      return tables[table].find((r) => r.Id === row)?.SkillDetailNum;
    }
    if (table === "resonate_chain/resonantchain") {
      return tables[table].find((r) => r.Id === row)
        ?.AttributesDescriptionParams;
    }
  };
  const result: Resonator[] = [];
  for (const r of resonators) {
    const kit = kits.get(r.id);
    if (!kit) {
      result.push(r);
      continue;
    }
    const { content, pins } = kit;
    for (const pin of pins.skills) {
      const row = tables["skill/skill"].find((s) => s.Id === pin.row);
      const description = row && texts.get(row.SkillDescribe);
      if (
        !description ||
        Hash.string(description) !== pin.hash ||
        (pin.damageList && pin.damageList.join() !== row?.DamageList?.join())
      ) {
        return yield* invalid(
          `${pin.effect}: review skill ${pin.row} text or damage list`
        );
      }
    }
    for (const pin of pins.chains) {
      const row = tables["resonate_chain/resonantchain"].find(
        (s) => s.Id === pin.row
      );
      const description = row && texts.get(row.AttributesDescription);
      if (!description || Hash.string(description) !== pin.hash) {
        return yield* invalid(`${pin.effect}: review chain ${pin.row} text`);
      }
    }
    const hits =
      r.id === 1306 ? [...r.hits, yield* thunderRage(tables)] : r.hits;
    const effects = yield* loadEffects(content, lookup, hits, review.hits);
    result.push({ ...r, hits, entity: { ...r.entity, effects } });
  }
  return result;
});
