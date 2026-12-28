import type { EchoItem } from "../../../../../../packages/shared-types/src/generated/EchoItem";
import type { FullTuning } from "../../../../../../packages/shared-types/src/generated/FullTuning";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { ResonatorTuning } from "../../../../../../packages/shared-types/src/generated/ResonatorTuning";
import type { TuningResult } from "../../../../../../packages/shared-types/src/generated/TuningResult";
import { percent } from "../../../workers/tuning-example";
import { missingTuneData, unavailable } from "./next-tune";

export type Chance = string | { name: string; fit: ResonatorTuning };
export type Chances = ReadonlyMap<string, Chance>;
const baseline = "We need a complete build without this Echo for comparison.";
export const missingRoster =
  "We need details for a supported Resonator to compare builds.";

export function missingChance(
  item: EchoItem,
  ids: Set<number> | undefined
): string | undefined {
  const reason = missingTuneData(item);
  if (reason !== undefined) {
    return reason ?? "Fully tuned";
  }
  if (ids && !ids.has(item.echoId)) {
    return "This Echo isn’t in the current game data.";
  }
  if (
    item.sonataId === undefined ||
    item.cost === undefined ||
    !item.mainStat
  ) {
    return "We need the Sonata, cost and main stat to compare builds.";
  }
}

export function bestFit(result: TuningResult, bundle: GameDataBundle): Chance {
  if (result.outcome !== "advice") {
    return result.outcome === "fullyTuned" ? "Fully tuned" : unavailable;
  }
  const [fit] = result.fits;
  if (!fit) {
    return missingRoster;
  }
  const name =
    bundle.entities.resonators.find((r) => r.id === fit.resonatorId)?.entity
      .names.en || `#${fit.resonatorId}`;
  return { name, fit };
}

export function probability(value?: Chance) {
  const plan = typeof value === "object" ? value.fit.fullTuning : undefined;
  return plan && !plan.noBaseline ? plan.upgradeProbability : undefined;
}

// Rounding must not turn a small chance into impossible, or a high one into certain.
export function chanceText(value: number) {
  if (value > 0 && value < 0.0005) {
    return "<0.1%";
  }
  return value < 1 && value >= 0.9995 ? ">99.9%" : percent.format(value);
}

function Plan({ label, plan }: { label: string; plan: FullTuning }) {
  return (
    <div>
      <p>
        {label}
        {!plan.noBaseline && (
          <>
            {" "}
            ·{" "}
            <strong className="text-foreground">
              {chanceText(plan.upgradeProbability)}
            </strong>{" "}
            {plan.estimated ? "estimate" : "exact"}
          </>
        )}
      </p>
      <p>
        {plan.expectedTuners} Premium Tuners ·{" "}
        {plan.echoExpEstimated && plan.expectedEchoExp > 0 ? "Est. " : ""}
        {plan.expectedEchoExp.toLocaleString("en-US")} Echo EXP
      </p>
    </div>
  );
}
export function BuildChance({
  value,
  updating,
}: {
  value?: Chance;
  updating: boolean;
}) {
  if (!value) {
    return updating ? "Updating chances…" : "Calculating chances…";
  }
  if (typeof value === "string") {
    return value;
  }
  const {
    name,
    fit: { nextTune, fullTuning },
  } = value;
  return (
    <div className="grid gap-1.5">
      <p className="text-foreground font-medium">
        {fullTuning.noBaseline
          ? "No baseline build"
          : `Chance of a better build for ${name}`}
      </p>
      {!!fullTuning.noBaseline && <p>{baseline}</p>}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-2">
        <Plan label="Next tune" plan={nextTune} />
        <Plan label="All remaining slots" plan={fullTuning} />
      </div>
      {!fullTuning.noBaseline &&
        !!(nextTune.shortlistTruncated || fullTuning.shortlistTruncated) && (
          <p>
            Chance within the shortlist. This chance covers only the builds we
            checked.
          </p>
        )}
    </div>
  );
}

export function nextVisible(
  visible: string[],
  chances: Chances,
  selected?: string
) {
  if (selected && !chances.has(selected)) {
    return selected;
  }
  return visible.find((id) => !chances.has(id));
}
