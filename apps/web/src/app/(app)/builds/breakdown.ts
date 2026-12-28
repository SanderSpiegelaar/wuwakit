import type { DamageCategory } from "../../../../../../packages/shared-types/src/generated/DamageCategory";
import type { ScenarioSkill } from "../../../../../../packages/shared-types/src/generated/ScenarioSkill";
import type { SkillDamage } from "../../../../../../packages/shared-types/src/generated/SkillDamage";
import type { BuildSheet } from "../../../workers/solver-client";
import { fortes } from "./details-data";

const categories: Record<DamageCategory, string> = {
  basic: "Basic Attack",
  heavy: "Heavy Attack",
  liberation: "Resonance Liberation",
  intro: "Intro Skill",
  skill: "Resonance Skill",
  echo: "Echo Skill",
  outro: "Outro Skill",
  tune_rupture: "Tune Rupture",
  hack: "Hack",
  tune_concord: "Tune Concord",
};

export function skillName(skill: ScenarioSkill) {
  return skill.kind === "forte" ? fortes[skill.value] : categories[skill.value];
}

export interface DamageRow {
  key: string;
  label: string;
  next?: SkillDamage;
  now?: SkillDamage;
  resonatorId: number;
}

export function damageRows(
  current: BuildSheet | null,
  proposed: BuildSheet
): DamageRow[] {
  const rows: DamageRow[] = [];
  const byKey = new Map<string, DamageRow>();
  function add(side: "now" | "next", skill: SkillDamage) {
    const key = `${skill.resonatorId}:${skill.skill.kind}:${skill.skill.value}`;
    let row = byKey.get(key);
    if (!row) {
      row = {
        key,
        label: skillName(skill.skill),
        resonatorId: skill.resonatorId,
      };
      byKey.set(key, row);
      rows.push(row);
    }
    row[side] = skill;
  }
  for (const skill of proposed.skills) {
    add("next", skill);
  }
  if (current) {
    for (const skill of current.skills) {
      add("now", skill);
    }
  }
  return rows;
}

export function damageTotal(sheet: BuildSheet) {
  return sheet.resonators.reduce((total, row) => total + row.damage, 0);
}

export function damageShare(skill: SkillDamage, sheet: BuildSheet) {
  const total = damageTotal(sheet);
  return total > 0 ? skill.damage / total : 0;
}
