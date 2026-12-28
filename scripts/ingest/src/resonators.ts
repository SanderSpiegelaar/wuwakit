import { Data, Effect } from "effect";
import type { DamageCategory } from "../../../packages/shared-types/src/generated/DamageCategory";
import type { Element } from "../../../packages/shared-types/src/generated/Element";
import type { Forte } from "../../../packages/shared-types/src/generated/Forte";
import type { Hit } from "../../../packages/shared-types/src/generated/Hit";
import type { Resonator } from "../../../packages/shared-types/src/generated/Resonator";
import type { ScalingStat } from "../../../packages/shared-types/src/generated/ScalingStat";
import type { StatKey } from "../../../packages/shared-types/src/generated/StatKey";
import type { WeaponType } from "../../../packages/shared-types/src/generated/WeaponType";
import type { tables } from "./tables";

type Source =
  | "role/roleinfo"
  | "property/baseproperty"
  | "property/rolepropertygrowth"
  | "skill/skill"
  | "skill/skilllevel"
  | "skillTree/skilltree"
  | "resonate_chain/resonantchain"
  | "damage/damage";
export type ResonatorTables = {
  [K in Source]: readonly (typeof tables)[K]["Type"][];
};
type Skill = ResonatorTables["skill/skill"][number];
type Damage = ResonatorTables["damage/damage"][number];

export class ResonatorError extends Data.TaggedError("ResonatorError")<{
  message: string;
}> {}
const invalid = (message: string) => new ResonatorError({ message });

const elements: Record<number, Element> = {
  1: "glacio",
  2: "fusion",
  3: "electro",
  4: "aero",
  5: "spectro",
  6: "havoc",
};
export const weaponTypes: Record<number, WeaponType> = {
  1: "broadblade",
  2: "sword",
  3: "pistols",
  4: "gauntlets",
  5: "rectifier",
};
export const fortes: Record<number, Forte> = {
  1: "normal",
  2: "skill",
  3: "liberation",
  5: "intro",
  6: "circuit",
};
const categories: Record<number, DamageCategory> = {
  0: "basic",
  1: "heavy",
  2: "liberation",
  3: "intro",
  4: "skill",
  5: "echo",
  7: "outro",
  12: "tune_rupture",
  14: "hack",
  15: "tune_concord",
};
const scaling: Record<number, ScalingStat> = {
  2: "hp",
  7: "atk",
  10: "def",
  11: "energy_regen",
};
const stats: Record<number, StatKey> = {
  8: "crit_rate",
  9: "crit_dmg",
  22: "glacio_dmg",
  23: "fusion_dmg",
  24: "electro_dmg",
  25: "aero_dmg",
  26: "spectro_dmg",
  27: "havoc_dmg",
  35: "healing_bonus",
  10002: "hp_pct",
  10007: "atk_pct",
  10010: "def_pct",
};

function eightNodes(
  rolls: Resonator["minorNodes"][number][]
): rolls is Resonator["minorNodes"] {
  return rolls.length === 8;
}

export const orderedMinorNodes = Effect.fnUntraced(function* (
  tree: ResonatorTables["skillTree/skilltree"]
) {
  const columns = tree
    .filter((n) => n.NodeType === 2)
    .sort((a, b) => a.Coordinate - b.Coordinate);
  const nodes = tree.filter((n) => n.NodeType === 4);
  const ordered: (typeof tree)[number][] = [];
  for (const column of columns) {
    let parent = column.NodeIndex;
    for (const coordinate of [1, 2]) {
      const parentIndex = parent;
      const node = nodes.find(
        (n) =>
          n.Coordinate === coordinate &&
          n.ParentNodes.length === 1 &&
          n.ParentNodes[0] === parentIndex
      );
      if (!node) {
        return yield* invalid(
          `Tree ${column.NodeGroup}: missing minor node under ${parent}`
        );
      }
      ordered.push(node);
      parent = node.NodeIndex;
    }
  }
  if (
    ordered.length !== 8 ||
    new Set(ordered).size !== nodes.length ||
    nodes.length !== 8
  ) {
    return yield* invalid("Expected eight minor nodes");
  }
  return ordered;
});

const minorNodes = Effect.fnUntraced(function* (
  tree: ResonatorTables["skillTree/skilltree"]
) {
  const rolls: Resonator["minorNodes"][number][] = [];
  for (const node of yield* orderedMinorNodes(tree)) {
    const [prop] = node.Property;
    const key = prop && stats[prop.Id];
    if (node.Property.length !== 1 || !prop || !key) {
      return yield* invalid(
        `Tree ${node.NodeGroup}: invalid minor node ${node.NodeIndex}, property ${prop?.Id}`
      );
    }
    // Ratio values come from float32. Remove representation noise at displayed precision.
    rolls.push({
      key,
      value: prop.IsRatio
        ? Math.round(prop.Value * 10_000) / 100
        : prop.Value / 100,
    });
  }
  if (!eightNodes(rolls)) {
    return yield* invalid("Expected eight minor nodes");
  }
  return rolls;
});

const hitLevels = Effect.fnUntraced(function* (
  { Id: id, CalculateType, RateLv, CureBaseValue }: Damage,
  count: number
) {
  const levels: Hit["levels"] = [];
  for (let index = 0; index < count; index += 1) {
    const rate = RateLv[RateLv.length === 1 ? 0 : index];
    const flatPoints =
      CalculateType === 1
        ? CureBaseValue[CureBaseValue.length === 1 ? 0 : index]
        : 0;
    if (rate === undefined || flatPoints === undefined) {
      return yield* invalid(`Damage ${id}: missing level ${index + 1}`);
    }
    levels.push({ multiplierPct: rate / 100, flatPoints });
  }
  return levels;
});

const normalizeHit = Effect.fnUntraced(function* (
  row: Damage,
  skill: Skill,
  cap: number
) {
  const { Id: id, CalculateType, RateLv, CureBaseValue } = row;
  const category = categories[row.Type];
  const scalingStat = scaling[row.RelatedProperty];
  if (!category) {
    return yield* invalid(`Damage ${id}: Type ${row.Type}`);
  }
  if (!scalingStat) {
    return yield* invalid(
      `Damage ${id}: RelatedProperty ${row.RelatedProperty}`
    );
  }
  // Buling's Ghost Gate Omen consumes 20% current HP. No outgoing hit or shield.
  if (CalculateType === 2 && id === 1_307_015_001 && skill.Id === 1_004_301) {
    return "hpCost";
  }
  if (CalculateType !== 0 && CalculateType !== 1) {
    return yield* invalid(`Damage ${id}: CalculateType ${CalculateType}`);
  }
  if (row.FormulaType === 3) {
    return "customFormula";
  }
  if (row.FormulaType !== 0 && row.FormulaType !== 1) {
    return yield* invalid(`Damage ${id}: FormulaType ${row.FormulaType}`);
  }
  if (
    CalculateType === 0 &&
    row.Element === 0 &&
    RateLv.length === 1 &&
    RateLv[0] === 0 &&
    CureBaseValue[0] === 0
  ) {
    return "elementlessZero";
  }
  const element = elements[row.Element];
  let kind: Hit["kind"];
  if (CalculateType === 1) {
    kind = { kind: "healing" };
  } else if (element) {
    kind = { kind: "damage", element, category };
  } else {
    return yield* invalid(`Damage ${id}: Element ${row.Element}`);
  }
  const count = RateLv.length === 1 && CureBaseValue.length === 1 ? 1 : cap;
  const forte = fortes[skill.SkillType];
  if (!forte && skill.SkillType !== 4 && skill.SkillType !== 11) {
    return yield* invalid(`Skill ${skill.Id}: SkillType ${skill.SkillType}`);
  }
  const levels = yield* hitLevels(row, count);
  return {
    id,
    kind,
    scalingStat,
    levels,
    ...(count > 1 ? { forte } : {}),
    // SubType 0 marks coordinated attacks. The other subtypes mean something else.
    ...(row.SubType.includes(0) ? { coordinated: true } : {}),
  } satisfies Hit;
});

interface Diagnostic {
  damageId: number;
  /** resourceScaling keeps its base hit. The other reasons emit none. */
  reason:
    | "missing"
    | "hpCost"
    | "elementlessZero"
    | "customFormula"
    | "resourceScaling";
  resonatorId: number;
  skillId: number;
}
// FormulaType 1 adds rate per stack of a kit resource. DATA-08 owns that part.
const extraFormula = (row?: Damage) =>
  row?.FormulaType === 1 ? ("resourceScaling" as const) : undefined;

const forteCap = Effect.fnUntraced(function* (
  skill: Skill,
  rows: ResonatorTables["skill/skilllevel"]
) {
  const levels = rows
    .filter((l) => l.SkillLevelGroupId === skill.SkillLevelGroupId)
    .map((l) => l.SkillId)
    .sort((a, b) => a - b);
  const cap = fortes[skill.SkillType] ? 10 : 1;
  if (levels.length !== cap || levels.some((level, i) => level !== i + 1)) {
    return yield* invalid(`Skill ${skill.Id}: invalid Forte levels`);
  }
  return cap;
});

const roleHits = Effect.fnUntraced(function* (
  role: ResonatorTables["role/roleinfo"][number],
  source: ResonatorTables,
  damage: ReadonlyMap<number, Damage>
) {
  const id = role.Id;
  const diagnostics: Diagnostic[] = [];
  const skills = source["skill/skill"].filter(
    (s) => s.SkillGroupId === role.SkillId && s.DamageList.length > 0
  );
  if (!skills.length) {
    return yield* invalid(`Role ${id}: missing skills`);
  }
  const hits: Hit[] = [];
  for (const skill of skills) {
    const cap = yield* forteCap(skill, source["skill/skilllevel"]);
    for (const damageId of skill.DamageList) {
      if (!Number.isSafeInteger(damageId) || damageId <= 0) {
        return yield* invalid(`Skill ${skill.Id}: unsafe ID ${damageId}`);
      }
      const row = damage.get(damageId);
      const hit = row ? yield* normalizeHit(row, skill, cap) : "missing";
      if (typeof hit !== "string") {
        hits.push(hit);
      }
      const reason = typeof hit === "string" ? hit : extraFormula(row);
      if (reason) {
        diagnostics.push({
          resonatorId: id,
          skillId: skill.Id,
          damageId,
          reason,
        });
      }
    }
  }
  return { hits, diagnostics };
});

const separators = /[^a-z0-9]+/gu;
export const normalizeResonators = Effect.fnUntraced(function* (
  source: ResonatorTables,
  texts: ReadonlyMap<string, string>
) {
  const damage = new Map(source["damage/damage"].map((row) => [row.Id, row]));
  const growth = source["property/rolepropertygrowth"];
  if (!growth.length) {
    return yield* invalid("Missing role growth");
  }
  const resonators: Resonator[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const role of source["role/roleinfo"]) {
    if (role.RoleType !== 1 || role.IsTrial) {
      continue;
    }
    const id = role.Id;
    const name = texts.get(role.Name);
    const element = elements[role.ElementId];
    const weaponType = weaponTypes[role.WeaponType];
    const base = source["property/baseproperty"].find(
      (b) => b.Id === role.PropertyId
    );
    if (!(name?.trim() && element && weaponType && base)) {
      return yield* invalid(
        `Role ${id}: missing name, element ${role.ElementId}, weapon ${role.WeaponType} or base ${role.PropertyId}`
      );
    }
    const chains = source["resonate_chain/resonantchain"].filter(
      (q) => q.GroupId === role.ResonantChainGroupId
    );
    if (new Set(chains.map((q) => q.GroupIndex)).size !== 6) {
      return yield* invalid(`Role ${id}: incomplete chain`);
    }
    const result = yield* roleHits(role, source, damage);
    diagnostics.push(...result.diagnostics);
    const slug = name.toLowerCase().replace(separators, "-");
    resonators.push({
      id,
      element,
      weaponType,
      entity: {
        slug: name.startsWith("Rover:") ? `${slug}-${id}` : slug,
        names: { en: name },
        assetKeys: [],
        effects: [],
      },
      hits: result.hits,
      minorNodes: yield* minorNodes(
        source["skillTree/skilltree"].filter(
          (t) => t.NodeGroup === role.SkillTreeGroupId
        )
      ),
      levels: growth.map((g) => ({
        level: g.Level,
        ascension: g.BreachLevel,
        baseHpPoints: (base.LifeMax * g.LifeMaxRatio) / 10_000,
        baseAtkPoints: (base.Atk * g.AtkRatio) / 10_000,
        baseDefPoints: (base.Def * g.DefRatio) / 10_000,
        critRatePct: base.Crit / 100,
        critDmgPct: base.CritDamage / 100,
        energyRegenPct: base.EnergyEfficiency / 100,
      })),
    });
  }
  return { resonators, diagnostics };
});
