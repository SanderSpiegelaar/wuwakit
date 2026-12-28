import type { EchoRollQuality } from "../../../../../../packages/shared-types/src/generated/EchoRollQuality";
import type { EchoRolls } from "../../../../../../packages/shared-types/src/generated/EchoRolls";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import { statParts } from "../echoes/display";

export interface RollRow {
  key: string;
  label: string;
  name: string;
  tier: EchoRollQuality["tier"];
  upper: boolean;
  value: string;
}

export interface RollGroup {
  instanceId: string;
  name: string;
  rows: RollRow[];
  slot: string;
}

export interface RollSummary {
  known: number;
  unknown: number;
  upper: number;
}

export function rollLabel(tier: EchoRollQuality["tier"]) {
  return tier ? `${tier.position} of ${tier.total}` : "Unknown";
}

export function upperHalf(tier: NonNullable<EchoRollQuality["tier"]>) {
  return tier.position * 2 > tier.total + 1;
}

export function rollGroups(
  bundle: GameDataBundle | undefined,
  echoes: EchoRolls[] | undefined,
  slots: (string | null)[]
): RollGroup[] {
  return (echoes ?? []).map((echo) => {
    const index = slots.indexOf(echo.instanceId);
    const name =
      bundle?.entities.echoes.find((row) => row.id === echo.echoId)?.entity
        .names.en || `#${echo.echoId}`;
    return {
      instanceId: echo.instanceId,
      name,
      slot: index === 0 ? "Main Echo" : `Echo ${index + 1}`,
      rows: echo.rolls.map((roll) => {
        const [statName, value] = statParts(roll);
        return {
          key: roll.key,
          name: statName,
          value: String(value),
          tier: roll.tier,
          label: rollLabel(roll.tier),
          upper: roll.tier ? upperHalf(roll.tier) : false,
        };
      }),
    };
  });
}

export function rollSummary(groups: RollGroup[]): RollSummary {
  const summary = { known: 0, upper: 0, unknown: 0 };
  for (const group of groups) {
    for (const row of group.rows) {
      if (row.tier) {
        summary.known += 1;
        if (row.upper) {
          summary.upper += 1;
        }
      } else {
        summary.unknown += 1;
      }
    }
  }
  return summary;
}

export function summaryText({ known, upper }: RollSummary) {
  if (known === 0) {
    return "No known rolls.";
  }
  return `${upper} of ${known} known ${known === 1 ? "roll is" : "rolls are"} in the upper half of their possible values.`;
}
