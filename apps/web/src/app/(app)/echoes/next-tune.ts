import type { EchoItem } from "../../../../../../packages/shared-types/src/generated/EchoItem";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";

export const unavailable = "Tuning chances unavailable.";
const crit = ["crit_rate", "crit_dmg"] as const;

export function missingTuneData(item: EchoItem) {
  const { rarity, level, substats } = item;
  if (rarity === undefined) {
    return "We need this Echo’s rarity to calculate a chance.";
  }
  if (rarity !== 5) {
    return rarity === 4
      ? "We don’t have tuning data for four-star Echoes."
      : "Tuning chances are available for five-star Echoes only.";
  }
  if (substats?.length === 5) {
    return null;
  }
  if (level === undefined) {
    return "We need this Echo’s level to calculate a chance.";
  }
  if (!substats) {
    return "We need the missing substats to compare builds.";
  }
}
export function nextTune(
  item: EchoItem,
  bundle: GameDataBundle | null | undefined
) {
  const reason = missingTuneData(item);
  const { level, substats } = item;
  if (reason !== undefined || level === undefined || !substats) {
    return reason;
  }
  if (!bundle) {
    return bundle === null ? unavailable : undefined;
  }
  if (!bundle.entities.echoes.some(({ id }) => id === item.echoId)) {
    return "This Echo isn’t in the current game data.";
  }
  const { costs, substats: pool } = bundle.echoTables;
  const unlock = costs.find((row) => row.rarityStars === 5)?.slotUnlockLevels[
    substats.length
  ];
  if (unlock === undefined) {
    return unavailable;
  }
  const current = substats.map(({ key }) => key);
  const missing = crit.filter((key) => !current.includes(key));
  // Rust requires a nonempty selection. With both Crit stats, ask for
  // the entire remaining pool and use only the cost.
  const wanted = missing.length
    ? missing
    : pool
        .filter((row) => row.rarityStars === 5 && !current.includes(row.key))
        .map((row) => row.key);
  return {
    request: { level, current, wanted },
    slot: current.length + 1,
    unlock,
    missing,
  };
}
