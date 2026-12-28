import type { TuningOdds } from "../../../../packages/shared-types/src/generated/TuningOdds";
import type { TuningOddsRequest } from "../../../../packages/shared-types/src/generated/TuningOddsRequest";

export const example: TuningOddsRequest = {
  level: 15,
  current: ["atk_pct", "energy_regen", "basic_dmg"],
  wanted: ["crit_rate", "crit_dmg"],
};
export const percent = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});
// Static HTML snapshot. The test compares every field with Session.tuningOdds.
export const sample: TuningOdds = {
  nextTune: {
    atLeastOne: 0.2,
    all: 0,
    tuners: 10,
    estimatedExp: 39_500,
    estimatedShellCredits: 5950,
  },
  allRemaining: {
    atLeastOne: 0.377_777_777_777_777_77,
    all: 0.022_222_222_222_222_223,
    tuners: 20,
    estimatedExp: 103_000,
    estimatedShellCredits: 14_300,
  },
};
