import type { ActiveEndgame } from "../../../../../../../packages/shared-types/src/generated/ActiveEndgame";
import type { GameDataBundle } from "../../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { Stage } from "../squads/cycles";
import { prepareSquads } from "../squads/plan";

const keys = {
  tower_of_adversity: "towerOfAdversity",
  whimpering_wastes: "whimperingWastes",
  doubled_pawns_matrix: "doubledPawnsMatrix",
} as const;

export interface Selection {
  id: string;
  offset: number;
  resonatorId?: number;
  stage: Stage;
}

export function endgameInput(
  bundle: GameDataBundle,
  account: string,
  requested: number[],
  cost: number,
  selection: Selection
) {
  const { id, stage, offset, resonatorId } = selection;
  const { cycle, enemy } = stage;
  const activeEndgame: ActiveEndgame = {
    [keys[cycle.mode]]: {
      cycleEndsAt: cycle.endsAt - (cycle.endsBasis === "server" ? offset : 0),
      hazardBuffs: JSON.parse(cycle.buffsJson),
      stageResistances: { [id]: enemy },
    },
  };
  const action = "endgame" as const;
  if (resonatorId !== undefined) {
    return {
      account,
      requested: [],
      request: null,
      planner: { action, resonatorId },
      activeEndgame,
    };
  }
  if (requested.length !== 3) {
    return "Add levels and Forte details for all three Resonators or choose one build.";
  }
  const { entries } = prepareSquads(
    bundle,
    [{ members: requested, stage: id, weight: 1 }],
    new Map([[id, stage]]),
    cost
  );
  const squad = entries[0]?.request;
  if (!squad) {
    return "Squad advice needs the enemy level and each member’s elemental resistance. Choose another stage or one build.";
  }
  return {
    account,
    requested,
    request: { kind: "teamSearch" as const, squads: [squad] },
    planner: { action },
    activeEndgame,
  };
}
