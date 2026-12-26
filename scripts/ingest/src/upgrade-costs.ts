import { Data, Effect } from "effect";
import type { UpgradeCost } from "../../../packages/shared-types/src/generated/UpgradeCost";
import type { UpgradeCosts } from "../../../packages/shared-types/src/generated/UpgradeCosts";
import type { UpgradeTarget } from "../../../packages/shared-types/src/generated/UpgradeTarget";
import { tierRecipes } from "./items";
import { fortes, orderedMinorNodes } from "./resonators";
import type { tables } from "./tables";

type Source =
  | "role/roleinfo"
  | "role_level/rolebreach"
  | "role_level/rolelevelconsume"
  | "skill/skill"
  | "skill/skilllevel"
  | "skillTree/skilltree"
  | "weapon/weaponconf"
  | "weapon/weaponbreach"
  | "weapon/weaponlevel"
  | "role/roleexpitem"
  | "weapon/weaponexpitem"
  | "phantom/phantomexpitem"
  | "compose/synthesisformula";
export type UpgradeTables = {
  [K in Source]: readonly (typeof tables)[K]["Type"][];
};

export class UpgradeError extends Data.TaggedError("UpgradeError")<{
  message: string;
}> {}
const invalid = (message: string) => new UpgradeError({ message });
// The solver reads these as u32.
const isU32 = (n = -1) => Number.isInteger(n) && n >= 0 && n <= 4_294_967_295;

function cost(
  target: UpgradeTarget,
  pairs: readonly { Key: number; Value: number }[],
  gold = 0
): UpgradeCost {
  let shellCredits = gold;
  const materials: UpgradeCost["materials"] = [];
  for (const { Key: itemId, Value: quantity } of pairs) {
    if (itemId === 2) {
      shellCredits += quantity;
    } else {
      materials.push({ itemId, quantity });
    }
  }
  return { target, materials, shellCredits, exp: 0 };
}

const minorCosts = Effect.fnUntraced(function* (
  tree: UpgradeTables["skillTree/skilltree"],
  resonatorId: number
) {
  const nodes = yield* orderedMinorNodes(tree).pipe(
    Effect.mapError((e) => invalid(e.message))
  );
  const steps: UpgradeCost[] = [];
  for (const nodeIndex of [0, 1, 2, 3, 4, 5, 6, 7] as const) {
    const node = nodes[nodeIndex];
    if (!node?.Consume.length) {
      return yield* invalid(`Missing minor node cost ${nodeIndex}`);
    }
    steps.push(
      cost({ kind: "minor_node", resonatorId, nodeIndex }, node.Consume)
    );
  }
  return steps;
});

function hasForteLevels(levels: UpgradeTables["skill/skilllevel"]) {
  return (
    levels.length === 10 &&
    levels.every(
      (row, index) =>
        row.SkillId === index + 1 &&
        (index === 0 ? row.Consume.length === 0 : row.Consume.length > 0)
    )
  );
}

const skillCosts = Effect.fnUntraced(function* (
  raw: UpgradeTables,
  role: UpgradeTables["role/roleinfo"][number]
) {
  const resonatorId = role.Id;
  const tree = raw["skillTree/skilltree"].filter(
    (n) => n.NodeGroup === role.SkillTreeGroupId
  );
  const steps = yield* minorCosts(tree, resonatorId);
  const seen = new Set<string | number>();
  for (const node of tree.filter((n) => n.NodeType !== 4)) {
    const skill = raw["skill/skill"].find((s) => s.Id === node.SkillId);
    if (!skill) {
      return yield* invalid(`Missing skill ${node.SkillId}`);
    }
    const levels = raw["skill/skilllevel"]
      .filter((l) => l.SkillLevelGroupId === skill.SkillLevelGroupId)
      .sort((a, b) => a.SkillId - b.SkillId);
    if (
      (skill.SkillType === 11 || skill.SkillType === 12) &&
      levels.every((l) => !l.Consume.length)
    ) {
      continue;
    }
    if (skill.SkillType === 4) {
      const skillIndex = node.Coordinate - 2;
      const [unlock] = levels;
      if (
        (skillIndex !== 0 && skillIndex !== 1) ||
        levels.length !== 1 ||
        unlock?.SkillId !== 1 ||
        !unlock.Consume.length ||
        seen.has(skillIndex)
      ) {
        return yield* invalid(`Invalid inherent skill ${skill.Id}`);
      }
      seen.add(skillIndex);
      steps.push(
        cost(
          { kind: "inherent_skill", resonatorId, skillIndex },
          unlock.Consume
        )
      );
      continue;
    }
    const forte = fortes[skill.SkillType];
    if (!forte || seen.has(forte) || !hasForteLevels(levels)) {
      return yield* invalid(
        `Invalid Forte levels for skill ${skill.Id} (type ${skill.SkillType})`
      );
    }
    seen.add(forte);
    for (const level of levels.slice(1)) {
      steps.push(
        cost(
          { kind: "forte", resonatorId, forte, toLevel: level.SkillId },
          level.Consume
        )
      );
    }
  }
  if (seen.size !== 7) {
    return yield* invalid("Expected five Fortes and two inherent skills");
  }
  return steps;
});

const levelCosts = Effect.fnUntraced(function* (
  owner: { resonatorId: number } | { weaponId: number },
  cap: number,
  curve: { toLevel: number; exp: number }[]
) {
  const steps: UpgradeCost[] = [];
  const levels = curve
    .filter((l) => l.toLevel >= 2 && l.toLevel <= cap)
    .sort((a, b) => a.toLevel - b.toLevel);
  if (
    levels.length !== cap - 1 ||
    levels.some(
      (l, i) =>
        l.toLevel !== i + 2 || !Number.isSafeInteger(l.exp) || l.exp <= 0
    )
  ) {
    return yield* invalid(`Invalid EXP curve to level ${cap}`);
  }
  for (const { toLevel, exp } of levels) {
    const target: UpgradeTarget =
      "weaponId" in owner
        ? { kind: "weapon_level", ...owner, toLevel }
        : { kind: "resonator_level", ...owner, toLevel };
    steps.push({ target, exp, materials: [], shellCredits: 0 });
  }
  return steps;
});

const roleCosts = Effect.fnUntraced(function* (
  raw: UpgradeTables,
  role: UpgradeTables["role/roleinfo"][number]
) {
  const resonatorId = role.Id;
  const breaches = raw["role_level/rolebreach"]
    .filter((b) => b.BreachGroupId === role.BreachId)
    .sort((a, b) => a.BreachLevel - b.BreachLevel);
  const last = breaches.at(-1);
  if (
    !last ||
    breaches.length !== 7 ||
    breaches.some(
      (b, i) =>
        b.BreachLevel !== i ||
        (i === 0 ? b.BreachConsume.length > 0 : !b.BreachConsume.length)
    )
  ) {
    return yield* invalid(`Invalid breach group ${role.BreachId}`);
  }
  const steps = yield* levelCosts(
    { resonatorId },
    last.MaxLevel,
    raw["role_level/rolelevelconsume"]
      .filter((l) => l.ConsumeGroupId === role.LevelConsumeId)
      .map((l) => ({ toLevel: l.Level, exp: l.ExpCount }))
  );
  for (const b of breaches.slice(1)) {
    steps.push(
      cost(
        {
          kind: "resonator_ascension",
          resonatorId,
          toAscension: b.BreachLevel,
        },
        b.BreachConsume
      )
    );
  }
  steps.push(...(yield* skillCosts(raw, role)));
  return steps;
});

const weaponCosts = Effect.fnUntraced(function* (
  raw: UpgradeTables,
  w: UpgradeTables["weapon/weaponconf"][number]
) {
  const weaponId = w.ItemId;
  const breaches = raw["weapon/weaponbreach"]
    .filter((b) => b.BreachId === w.BreachId)
    .sort((a, b) => a.Level - b.Level);
  const last = breaches.at(-1);
  if (!last || breaches.some((b, i) => b.Level !== i)) {
    return yield* invalid(`Invalid breach group ${w.BreachId}`);
  }
  // Both weapon tables charge at the source level. Stop at the last available cap.
  const steps = yield* levelCosts(
    { weaponId },
    last.LevelLimit,
    raw["weapon/weaponlevel"]
      .filter((l) => l.LevelId === w.LevelId)
      .map((l) => ({ toLevel: l.Level + 1, exp: l.Exp }))
  );
  for (const b of breaches.slice(0, -1)) {
    steps.push(
      cost(
        { kind: "weapon_ascension", weaponId, toAscension: b.Level + 1 },
        b.Consume,
        b.GoldConsume
      )
    );
  }
  return steps;
});

const synthesisCosts = Effect.fnUntraced(function* (raw: UpgradeTables) {
  const recipes = tierRecipes(raw["compose/synthesisformula"]);
  const next = new Map(recipes.map((r) => [r.inputItemId, r.outputItemId]));
  if (next.size !== recipes.length) {
    return yield* invalid("Duplicate synthesis input");
  }
  for (const start of next.keys()) {
    const visited = new Set<number>();
    for (
      let id: number | undefined = start;
      id !== undefined;
      id = next.get(id)
    ) {
      if (visited.has(id)) {
        return yield* invalid(`Synthesis cycle at item ${id}`);
      }
      visited.add(id);
    }
  }
  return recipes;
});

export const normalizeUpgradeCosts = Effect.fnUntraced(function* (
  raw: UpgradeTables
) {
  const synthesis = yield* synthesisCosts(raw);
  const expItems: UpgradeCosts["expItems"] = [];
  // The tables price weapon items only. Seen in game on 2026-12-26: Echo EXP
  // costs 500 Shell Credits per 5,000, Resonator EXP 11,655 for the 33,300 to
  // level 20. The game does not charge for Resonator EXP above the level cap.
  for (const row of raw["role/roleexpitem"]) {
    expItems.push({
      kind: "resonator",
      itemId: row.Id,
      expPerItem: row.BasicExp,
      shellCreditsPerItem: (row.BasicExp * 35) / 100,
    });
  }
  for (const row of raw["weapon/weaponexpitem"]) {
    expItems.push({
      kind: "weapon",
      itemId: row.Id,
      expPerItem: row.BasicExp,
      shellCreditsPerItem: row.Cost,
    });
  }
  for (const row of raw["phantom/phantomexpitem"]) {
    expItems.push({
      kind: "echo",
      itemId: row.ItemId,
      expPerItem: row.Exp,
      shellCreditsPerItem: row.Exp / 10,
    });
  }
  if (
    new Set(expItems.map((item) => item.itemId)).size !== expItems.length ||
    expItems.some(
      (item) =>
        !(isU32(item.expPerItem) && isU32(item.shellCreditsPerItem)) ||
        item.expPerItem === 0
    )
  ) {
    return yield* invalid("Duplicate or invalid EXP item");
  }
  const steps: UpgradeCost[] = [];
  for (const role of raw["role/roleinfo"]) {
    if (role.RoleType !== 1 || role.IsTrial) {
      continue;
    }
    steps.push(
      ...(yield* roleCosts(raw, role).pipe(
        Effect.mapError((e) => invalid(`Role ${role.Id}: ${e.message}`))
      ))
    );
  }
  for (const w of raw["weapon/weaponconf"]) {
    if (!w.IsShow) {
      continue;
    }
    steps.push(
      ...(yield* weaponCosts(raw, w).pipe(
        Effect.mapError((e) => invalid(`Weapon ${w.ItemId}: ${e.message}`))
      ))
    );
  }
  const costs: UpgradeCosts = { steps, synthesis, expItems };
  return costs;
});
