import type { AccountDiagnostic } from "../../../../packages/shared-types/src/generated/AccountDiagnostic";
import type { GameDataBundle } from "../../../../packages/shared-types/src/generated/GameDataBundle";
import type { SquadDiagnostic } from "../../../../packages/shared-types/src/generated/SquadDiagnostic";

type Entities = GameDataBundle["entities"];
export type ItemLabel = (id: string) => string | undefined;
// Keep the full solver precision in the preview and make small changes visible.
const amount = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
  maximumSignificantDigits: 3,
  roundingPriority: "morePrecision",
});
const signed = (value: number) =>
  `${value > 0 ? "+" : ""}${amount.format(value)}%`;

function comparison(
  row: SquadDiagnostic,
  owner: (id?: number | null) => string,
  item: ItemLabel
) {
  const limits = row.searchLimits;
  const change = row.dpsGainPct === null ? "unknown" : signed(row.dpsGainPct);
  const lines = [
    "Conflict-free squad gear",
    `Current DPS ${row.currentDps === null ? "unknown" : amount.format(row.currentDps)} · Proposed DPS ${amount.format(row.optimalConflictFreeDps)} · Change ${change}`,
    limits.exhaustive
      ? "Exhaustive search."
      : `Up to ${limits.shortlistSize} builds per weapon. Better combinations may exist.`,
  ];
  for (const issue of row.bottlenecks) {
    const name = owner(issue.resonator);
    lines.push(
      issue.issue === "ER_SHORTFALL"
        ? `${name} falls short on Energy Regen · ${issue.current}% equipped, ${issue.target}% needed.`
        : `${name} with ${item(issue.instanceId) ?? issue.instanceId} · ${signed(issue.deltaPct)} squad DPS`
    );
  }
  if (!row.recommendedSwaps.length) {
    lines.push("No moves recommended.");
  }
  for (const move of row.recommendedSwaps) {
    const slot = move.toSlot ? ` · Slot ${move.toSlot}` : "";
    lines.push(
      "",
      `${move.itemKind === "echo" ? "Echo" : "Weapon"} · ${owner(move.from)} → ${owner(move.to)}${slot}\n${item(move.instanceId) ?? move.instanceId}`
    );
  }
  return lines;
}

// The model chooses which member to explain first. Keep the full set of moves together.
export function endgameText(
  ref: { cycle: string; subject: string; focus: string },
  data: AccountDiagnostic,
  entities: Entities,
  item: ItemLabel = () => undefined
) {
  const cycles = Object.entries(data.activeEndgame ?? {});
  const selected = cycles.find(
    ([key]) => ref.cycle === `activeEndgame.${key}`
  )?.[1];
  const stages = Object.values(selected?.stageResistances ?? {});
  const [enemy] = stages;
  const builds = data.builds ?? [];
  const focus = builds.find((_, i) => ref.focus === `builds[${i}]`);
  const squad = data.squadDiagnostics?.[0];
  if (
    !selected ||
    selected.cycleEndsAt <= Date.now() ||
    cycles.length !== 1 ||
    stages.length !== 1 ||
    !enemy ||
    !focus
  ) {
    return;
  }
  if (squad) {
    if (
      ref.subject !== "squadDiagnostics[0]" ||
      !squad.stageBuffsNotCalculated ||
      data.squadDiagnostics?.length !== 1 ||
      !squad.team.includes(focus.resonatorId)
    ) {
      return;
    }
  } else if (ref.subject !== "builds[0]" || builds.length !== 1) {
    return;
  }
  function owner(id?: number | null) {
    if (id === undefined) {
      return "Unknown";
    }
    if (id === null) {
      return "Bag";
    }
    return (
      entities.resonators.find((r) => r.id === id)?.entity.names.en ??
      `Resonator ${id}`
    );
  }
  const lines = [
    "Stage matchup",
    "Higher resistance reduces damage of that element.",
  ];
  const members = squad?.team ?? [focus.resonatorId];
  for (const id of [
    focus.resonatorId,
    ...members.filter((n) => n !== focus.resonatorId),
  ]) {
    const element = entities.resonators.find((r) => r.id === id)?.element;
    if (!element) {
      return;
    }
    const resistance = enemy.resistances?.[element];
    lines.push(
      `${owner(id)} · Enemy ${element} resistance ${resistance === undefined ? "unknown" : `${resistance}%`}`
    );
  }
  lines.push("Stage buffs are not calculated.");
  if (squad) {
    lines.push("", ...comparison(squad, owner, item));
  } else {
    lines.push("", ...buildText(focus, entities, owner(focus.resonatorId)));
  }
  return lines.join("\n");
}

function buildText(
  focus: NonNullable<AccountDiagnostic["builds"]>[number],
  entities: Entities,
  name: string
) {
  const weapon = entities.weapons.find((w) => w.id === focus.weaponId)?.entity
    .names.en;
  const echo = entities.echoes.find((e) => e.id === focus.mainEchoId)?.entity
    .names.en;
  const lines = [
    `${name} · Level ${focus.level ?? "unknown"} · Chain ${focus.resonanceChain ?? "unknown"}`,
    `Weapon · ${weapon ?? focus.weaponId ?? "unknown"} · Rank ${focus.weaponRank ?? "unknown"}`,
    `Main Echo · ${echo ?? focus.mainEchoId ?? "unknown"}`,
    `Default scenario DPS · ${focus.dps === undefined ? "unknown" : amount.format(focus.dps)}`,
  ];
  for (const stat of focus.finalStats) {
    const label = stat.key
      .replace("_flat", "")
      .replaceAll("_", " ")
      .toUpperCase();
    lines.push(
      `${label} · ${amount.format(stat.value)}${stat.key.endsWith("_flat") ? "" : "%"}`
    );
  }
  if (focus.unknownFields.length) {
    lines.push(`Unknown · ${focus.unknownFields.join(", ")}`);
  }
  return lines;
}
