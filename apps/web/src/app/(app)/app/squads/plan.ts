import type { GameDataBundle } from "../../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { SquadRequest } from "../../../../../../../packages/shared-types/src/generated/SquadRequest";
import type { Stage } from "./cycles";

export interface Squad {
  members: number[];
  stage: string;
  weight: number;
}

export function emptySquad(): Squad {
  return { members: [], stage: "", weight: 1 };
}

export function serialize(squads: Squad[]) {
  return squads
    .map(
      ({ members, stage, weight }) =>
        [weight, ...members].join(",") + (stage ? `@${stage}` : "")
    )
    .join("|");
}

export function readPlan(
  raw: string | null,
  owned: Map<number, string>,
  stages: Map<string, unknown> | undefined
) {
  const entries = raw?.split("|", 4) ?? [];
  const available = new Set(owned.keys());
  const squads = Array.from(
    { length: entries.length >= 3 ? 3 : 2 },
    (_, index) => {
      const squad = emptySquad();
      const [team = "", stage = ""] = (entries[index] ?? "").split("@");
      const [weight = "", ...ids] = team.split(",");
      if (["1", "2", "3"].includes(weight)) {
        squad.weight = Number(weight);
      }
      if (!stages || stages.has(stage)) {
        squad.stage = stage;
      }
      for (const id of ids) {
        if (squad.members.length === 3) {
          break;
        }
        if (String(Number(id)) === id && available.delete(Number(id))) {
          squad.members.push(Number(id));
        }
      }
      return squad;
    }
  );
  return { squads, ignored: raw !== null && serialize(squads) !== raw };
}

export function sameTeam(ids: number[], members: number[]) {
  return (
    ids.length === members.length && ids.every((id) => members.includes(id))
  );
}

export interface Entry {
  index: number;
  members: number[];
  request: SquadRequest;
}

export function prepareSquads(
  bundle: GameDataBundle,
  squads: Squad[],
  stages: Map<string, Stage>,
  costLimit: number
) {
  const entries: Entry[] = [];
  const notes: string[] = [];
  for (const [index, squad] of squads.entries()) {
    const { members, weight } = squad;
    if (!members.length) {
      continue;
    }
    const scenario = bundle.scenarios.find(
      (s) => s.resonatorIds.length === 3 && sameTeam(s.resonatorIds, members)
    );
    if (!scenario) {
      notes.push(
        `Squad ${index + 1} isn’t supported yet. You can still plan it.`
      );
      continue;
    }
    const enemy = stages.get(squad.stage)?.enemy;
    const missing = bundle.entities.resonators.some(
      (r) =>
        members.includes(r.id) && enemy?.resistances?.[r.element] === undefined
    );
    if (squad.stage && (!enemy?.enemyLevel || missing)) {
      notes.push(
        `Squad ${index + 1} needs more enemy details. Choose another stage or select No stage.`
      );
      continue;
    }
    const stage =
      enemy?.enemyLevel && enemy.resistances
        ? {
            id: squad.stage,
            level: enemy.enemyLevel,
            resistancesPct: enemy.resistances,
            enemyBaseDef: enemy.enemyBaseDef,
          }
        : null;
    entries.push({
      index,
      members,
      request: {
        scenario: scenario.id,
        weight,
        stage,
        overrides: members.map((resonatorId) => ({
          resonatorId,
          costLimit,
          energyRegenFloorPct: null,
          critRateFloorPct: null,
          include: [],
          exclude: [],
        })),
      },
    });
  }
  return { entries, notes };
}
