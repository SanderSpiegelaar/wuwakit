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
