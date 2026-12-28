import { Data, Effect, Schema } from "effect";
import type { ActiveBuff } from "../../../packages/shared-types/src/generated/ActiveBuff";
import type { CombatEffect } from "../../../packages/shared-types/src/generated/CombatEffect";
import type { Echo } from "../../../packages/shared-types/src/generated/Echo";
import type { Hit } from "../../../packages/shared-types/src/generated/Hit";
import type { ResonatorDefault } from "../../../packages/shared-types/src/generated/ResonatorDefault";
import type { Scenario } from "../../../packages/shared-types/src/generated/Scenario";
import type { ScenarioHit } from "../../../packages/shared-types/src/generated/ScenarioHit";
import defaultsContent from "../content/defaults.json";
import phaseOne from "../content/scenarios/augusta-mortefi-verina.json";

export class ScenarioError extends Data.TaggedError("ScenarioError")<{
  message: string;
}> {}
const invalid = (message: string) => new ScenarioError({ message });

export interface References {
  echoes: readonly Pick<Echo, "hitsByRarity" | "id">[];
  enemyIds: readonly string[];
  /** Weapon, Sonata and main-slot effects. */
  equipment: readonly CombatEffect[];
  resonators: readonly {
    id: number;
    hits: readonly Hit[];
    entity: { effects: readonly CombatEffect[] };
  }[];
  sonataIds: readonly number[];
}

const FRAMES_PER_SECOND = 60;
/** Augusta's rows that already contain the 25% of chain node 3. */
const strongerRow = /^1306\d{3}2\d{2}$/u;

const text = Schema.NonEmptyString.check(Schema.isTrimmed());
const natural = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const positive = Schema.Int.check(Schema.isGreaterThan(0));
const triggers = Schema.optionalKey(Schema.Record(Schema.String, positive));
const timing = {
  /** Frames from the start of the action, as in WuwaLAB's data. */
  at: Schema.NonEmptyArray(natural),
  /** Extra hits this one hit sets off: effect ID and stacks. */
  triggers,
};
const contentSchema = Schema.Struct({
  id: text,
  status: text,
  enemyId: text,
  resonatorIds: Schema.NonEmptyArray(positive),
  /** Waiting for cooldowns at the end of the loop. */
  waitFrames: natural,
  actions: Schema.NonEmptyArray(
    Schema.Struct({
      name: text,
      resonatorId: positive,
      timing: text,
      totalFrames: natural,
      /** Always starts at frame 0 of the action. */
      timeStopFrames: natural,
      hits: Schema.NonEmptyArray(
        Schema.Union([
          Schema.Struct({ hitId: positive, ...timing }),
          Schema.Struct({ echoId: positive, mainEcho: natural, ...timing }),
        ])
      ),
    })
  ),
  /** From and until are game frames of the loop. Until is not included and may lie in the next loop. */
  windows: Schema.Array(
    Schema.Struct({
      effectId: text,
      providerResonatorId: positive,
      providerWeaponRank: Schema.optionalKey(Schema.Literals([1, 2, 3, 4, 5])),
      stacksFrom: Schema.NonEmptyArray(Schema.Tuple([natural, positive])),
      until: positive,
      /** What is left while the provider has not unlocked this Inherent Skill. */
      withoutInherentSkill: Schema.optionalKey(
        Schema.Struct({
          node: Schema.Literals([1, 2]),
          stacksFrom: Schema.NonEmptyArray(Schema.Tuple([natural, positive])),
          until: positive,
        })
      ),
      why: text,
    })
  ),
});
type Content = typeof contentSchema.Type;
type Action = Content["actions"][number];
type ContentHit = Action["hits"][number];

const decided = <S extends Schema.Top>(value: S) =>
  Schema.Struct({ value, date: text, why: text });
const pct = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));
const defaultsSchema = Schema.Struct({
  status: text,
  defaults: Schema.NonEmptyArray(
    Schema.Struct({
      resonatorId: positive,
      scenarioId: text,
      energyRegenFloorPct: decided(pct),
      critRateFloorPct: decided(pct),
      score: Schema.Union([
        Schema.Struct({
          kind: Schema.Literal("own_dps"),
          date: text,
          why: text,
        }),
        Schema.Struct({
          kind: Schema.Literal("stat_weights"),
          // Only what Phase 1 uses. Percent keys of HP, ATK and DEF are never final stats.
          weights: Schema.Struct({
            healing_bonus: decided(pct),
            atk_flat: decided(pct),
          }),
        }),
      ]),
      requiredSonata: Schema.optionalKey(decided(positive)),
    })
  ),
});

const decode = <S extends Schema.Decoder<unknown>>(schema: S, input: unknown) =>
  Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(input).pipe(
    Effect.mapError((e) => invalid(e.message))
  );

const gameFrames = (action: Action, frame: number) =>
  frame - Math.min(frame, action.timeStopFrames);

type Span = Pick<Content["windows"][number], "stacksFrom" | "until">;
/** Stacks at a frame, also from a window that began in the last loop. */
function stacksAt({ stacksFrom, until }: Span, frame: number, loop: number) {
  for (const at of [frame, frame + loop]) {
    const stacks =
      at < until && stacksFrom.findLast(([from]) => from <= at)?.[1];
    if (stacks) {
      return stacks;
    }
  }
  return 0;
}

/** Set only when the locked Inherent Skill changes the stacks. */
function lockedStacks(
  { withoutInherentSkill: locked }: Content["windows"][number],
  stacks: number,
  frame: number,
  loop: number
): Pick<ActiveBuff, "withoutInherentSkill"> {
  if (!locked) {
    return {};
  }
  const left = stacksAt(locked, frame, loop);
  return left < stacks
    ? { withoutInherentSkill: { node: locked.node, stacks: left } }
    : {};
}

const checkHit = Effect.fnUntraced(function* (
  hit: ContentHit,
  { name, resonatorId }: Action,
  refs: References
) {
  if ("mainEcho" in hit) {
    if (
      !refs.echoes.some(
        (e) =>
          e.id === hit.echoId &&
          Object.values(e.hitsByRarity).some(
            (hits) => hits?.[hit.mainEcho]?.kind.kind === "damage"
          )
      )
    ) {
      return yield* invalid(`${name}: unknown Echo hit ${hit.mainEcho}`);
    }
    return {
      kind: "main_echo",
      echoId: hit.echoId,
      index: hit.mainEcho,
    } as const;
  }
  const { hitId } = hit;
  if (strongerRow.test(String(hitId))) {
    return yield* invalid(`${name}: ${hitId} already contains chain node 3`);
  }
  const row = refs.resonators
    .find((r) => r.id === resonatorId)
    ?.hits.find((h) => h.id === hitId);
  if (row?.kind.kind !== "damage") {
    return yield* invalid(`${name}: unknown damage hit ${hitId}`);
  }
  return { kind: "resonator", hitId } as const;
});

type Effects = ReadonlyMap<string, { effect: CombatEffect; owner?: number }>;
function indexEffects(refs: References): Effects {
  return new Map([
    // Equipment has no owner. The content names the wearer.
    ...refs.equipment.map((effect) => [effect.id, { effect }] as const),
    ...refs.resonators.flatMap((r) =>
      r.entity.effects.map(
        (effect) => [effect.id, { effect, owner: r.id }] as const
      )
    ),
  ]);
}

function increasingFrames(frames: readonly (readonly [number, number])[]) {
  return frames.every(
    ([frame], i) =>
      i === 0 || frame > (frames[i - 1]?.[0] ?? Number.POSITIVE_INFINITY)
  );
}

const checkContent = Effect.fnUntraced(function* (
  { id, enemyId, resonatorIds, actions, windows }: Content,
  refs: References,
  effects: Effects
) {
  if (!refs.enemyIds.includes(enemyId)) {
    return yield* invalid(`${id}: unknown enemy ${enemyId}`);
  }
  if (new Set(resonatorIds).size !== resonatorIds.length) {
    return yield* invalid(`${id}: duplicate Resonator`);
  }
  const known = refs.resonators.map((r) => r.id);
  for (const member of [
    ...resonatorIds,
    ...actions.map((a) => a.resonatorId),
    ...windows.map((w) => w.providerResonatorId),
  ]) {
    if (!(resonatorIds.includes(member) && known.includes(member))) {
      return yield* invalid(`${id}: unknown Resonator ${member}`);
    }
  }
  for (const {
    effectId,
    providerResonatorId: by,
    stacksFrom,
    withoutInherentSkill,
  } of windows) {
    const entry = effects.get(effectId);
    if (!entry || (entry.owner ?? by) !== by) {
      return yield* invalid(`${id}: unknown effect ${effectId} of ${by}`);
    }
    if (
      !increasingFrames(stacksFrom) ||
      (withoutInherentSkill &&
        !increasingFrames(withoutInherentSkill.stacksFrom))
    ) {
      return yield* invalid(`${id}: ${effectId} stack frames must increase`);
    }
  }
});

const triggeredBy = Effect.fnUntraced(function* (
  row: ContentHit,
  { name, resonatorId }: Action,
  { resonatorIds }: Content,
  effects: Effects
) {
  const buffs: ActiveBuff[] = [];
  for (const [effectId, stacks] of Object.entries(row.triggers ?? {})) {
    const entry = effects.get(effectId);
    const providerResonatorId = entry?.owner ?? resonatorId;
    // A row with several hits becomes several entries, which would repeat the trigger.
    if (
      entry?.effect.effect.kind !== "extra_hits" ||
      !resonatorIds.includes(providerResonatorId) ||
      row.at.length !== 1
    ) {
      return yield* invalid(`${name}: wrong trigger ${effectId}`);
    }
    buffs.push({ effectId, providerResonatorId, stacks });
  }
  return buffs;
});

/** Whether a window's effect can matter for a hit of this Resonator. */
function reaches(
  { effectId, providerResonatorId }: Content["windows"][number],
  resonatorId: number,
  triggered: readonly ActiveBuff[],
  effects: Effects
) {
  const own = providerResonatorId === resonatorId;
  const target = effects.get(effectId)?.effect.target;
  if (target === "self") {
    // A teammate's self buff matters only for an extra hit it sends out.
    return (
      own ||
      triggered.some((t) => t.providerResonatorId === providerResonatorId)
    );
  }
  return !(own && target === "incoming");
}

interface Landing {
  /** Order within a time stop, where every hit has the same game frame. */
  action: number;
  at: number;
  frame: number;
  hit: ScenarioHit;
  triggers: boolean;
}
function mergeRepeats(timeline: readonly Landing[]) {
  const hits: ScenarioHit[] = [];
  for (const { hit, triggers: single } of timeline) {
    const last = hits.at(-1);
    // Extra hits count once per entry, so an entry with a trigger stays alone.
    if (
      !single &&
      last &&
      JSON.stringify({ ...last, count: 1 }) === JSON.stringify(hit)
    ) {
      last.count += 1;
    } else {
      hits.push({ ...hit });
    }
  }
  return hits;
}

const expand = Effect.fnUntraced(function* (input: unknown, refs: References) {
  const content = yield* decode(contentSchema, input);
  const { id, enemyId, resonatorIds, actions, windows } = content;
  const effects = indexEffects(refs);
  yield* checkContent(content, refs, effects);
  const loopFrames =
    actions.reduce((sum, a) => sum + gameFrames(a, a.totalFrames), 0) +
    content.waitFrames;
  if (loopFrames <= 0) {
    return yield* invalid(`${id}: duration must be positive`);
  }

  const timeline: Landing[] = [];
  let start = 0;
  for (const [order, action] of actions.entries()) {
    const { resonatorId } = action;
    for (const row of action.hits) {
      const hit = yield* checkHit(row, action, refs);
      const triggered = yield* triggeredBy(row, action, content, effects);
      const candidates = windows.filter((w) =>
        reaches(w, resonatorId, triggered, effects)
      );
      for (const at of row.at) {
        const frame = start + gameFrames(action, at);
        const active = candidates.flatMap((window): ActiveBuff[] => {
          const { effectId, providerResonatorId, providerWeaponRank } = window;
          const stacks = stacksAt(window, frame, loopFrames);
          return stacks === 0
            ? []
            : [
                {
                  effectId,
                  providerResonatorId,
                  // The hitting Resonator uses its equipped rank.
                  ...(providerWeaponRank && providerResonatorId !== resonatorId
                    ? { providerWeaponRank }
                    : {}),
                  stacks,
                  ...lockedStacks(window, stacks, frame, loopFrames),
                },
              ];
        });
        timeline.push({
          action: order,
          at,
          frame,
          triggers: triggered.length > 0,
          hit: {
            resonatorId,
            hit,
            count: 1,
            activeBuffs: [...triggered, ...active],
          },
        });
      }
    }
    start += gameFrames(action, action.totalFrames);
  }

  timeline.sort(
    (a, b) => a.frame - b.frame || a.action - b.action || a.at - b.at
  );
  const scenario: Scenario = {
    id,
    resonatorIds: [...resonatorIds],
    enemyId,
    hits: mergeRepeats(timeline),
    durationSeconds: loopFrames / FRAMES_PER_SECOND,
  };
  return { scenario, timeline };
});

const expandDefaults = Effect.fnUntraced(function* (
  input: unknown,
  scenarios: readonly Scenario[],
  refs: References
) {
  const { defaults } = yield* decode(defaultsSchema, input);
  const result: ResonatorDefault[] = [];
  for (const d of defaults) {
    const { resonatorId, scenarioId, score, requiredSonata } = d;
    if (
      !scenarios.some(
        (s) => s.id === scenarioId && s.resonatorIds.includes(resonatorId)
      ) ||
      result.some((r) => r.resonatorId === resonatorId) ||
      (requiredSonata && !refs.sonataIds.includes(requiredSonata.value))
    ) {
      return yield* invalid(`Default ${resonatorId}: wrong reference`);
    }
    result.push({
      resonatorId,
      scenarioId,
      energyRegenFloorPct: d.energyRegenFloorPct.value,
      critRateFloorPct: d.critRateFloorPct.value,
      score:
        score.kind === "own_dps"
          ? { kind: "own_dps" }
          : {
              kind: "stat_weights",
              weights: {
                healing_bonus: score.weights.healing_bonus.value,
                atk_flat: score.weights.atk_flat.value,
              },
            },
      ...(requiredSonata ? { requiredSonataId: requiredSonata.value } : {}),
    });
  }
  return result;
});

/** Pass the kits and equipment effects as they go into the bundle. */
export const normalizeScenarios = Effect.fnUntraced(function* (
  refs: References,
  contents: readonly unknown[] = [phaseOne],
  defaults: unknown = defaultsContent
) {
  const expanded = yield* Effect.forEach(contents, (c) => expand(c, refs));
  const scenarios = expanded.map((e) => e.scenario);
  if (new Set(scenarios.map((s) => s.id)).size !== scenarios.length) {
    return yield* invalid("Duplicate scenario ID");
  }
  return {
    scenarios,
    resonatorDefaults: yield* expandDefaults(defaults, scenarios, refs),
    /** Landing frame of every single hit, for checks and reports. */
    timelines: expanded.map((e) => e.timeline),
  };
});
