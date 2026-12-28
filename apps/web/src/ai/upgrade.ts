import type { GameDataBundle } from "../../../../packages/shared-types/src/generated/GameDataBundle";
import type { UpgradeTarget } from "../../../../packages/shared-types/src/generated/UpgradeTarget";

const columns = {
  normal: "Basic Attack",
  skill: "Resonance Skill",
  circuit: "Forte Circuit",
  liberation: "Resonance Liberation",
  intro: "Intro Skill",
};
export function step(
  action: UpgradeTarget,
  bundle: Pick<GameDataBundle, "entities">
) {
  switch (action.kind) {
    case "forte":
      return `${columns[action.forte]} to level ${action.toLevel}`;
    case "minor_node":
      return `Stat node ${action.nodeIndex + 1}`;
    case "inherent_skill":
      return `Inherent Skill ${action.skillIndex + 1}`;
    case "resonator_level":
      return `Level ${action.toLevel}`;
    case "resonator_ascension":
      return `Ascension ${action.toAscension}`;
    case "weapon_level":
    case "weapon_ascension": {
      const weapon =
        bundle.entities.weapons.find((w) => w.id === action.weaponId)?.entity
          .names.en ?? "Weapon";
      return action.kind === "weapon_level"
        ? `${weapon} to level ${action.toLevel}`
        : `${weapon} to ascension ${action.toAscension}`;
    }
    default:
      return "Unknown upgrade";
  }
}
