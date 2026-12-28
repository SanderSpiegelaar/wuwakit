import type { AccountDiagnostic } from "../../../../packages/shared-types/src/generated/AccountDiagnostic";
import type { ActiveCycle } from "../../../../packages/shared-types/src/generated/ActiveCycle";
import type { MetaGuide } from "../../../../packages/shared-types/src/generated/MetaGuide";
import type { UpgradeTarget } from "../../../../packages/shared-types/src/generated/UpgradeTarget";

export type PlannerAction = "farming" | "cleanup" | "endgame" | "pulls";

// Select scalar fields even inside tagged unions. Never spread a source record.
type Keys<T> = T extends unknown ? keyof T : never;
type Selected<T, K> = T extends unknown ? Pick<T, Extract<K, keyof T>> : never;
function pick<T extends object, K extends Keys<T>>(
  row: T,
  ...keys: K[]
): Selected<T, K> {
  return Object.fromEntries(
    keys
      .filter((key) => Object.hasOwn(row, key))
      .map((key) => [key, Reflect.get(row, key)])
  ) as Selected<T, K>;
}

function target(row: UpgradeTarget) {
  return pick(
    row,
    "kind",
    "resonatorId",
    "weaponId",
    "toLevel",
    "toAscension",
    "forte",
    "nodeIndex",
    "skillIndex"
  );
}

const tuningKeys = [
  "noBaseline",
  "estimated",
  "shortlistTruncated",
  "expectedTuners",
  "expectedEchoExp",
  "echoExpEstimated",
  "upgradeProbability",
  "expectedGainPct",
] as const;

function cycle(row: ActiveCycle) {
  return {
    cycleEndsAt: row.cycleEndsAt,
    hazardBuffs: [...row.hazardBuffs],
    stageResistances: Object.fromEntries(
      Object.entries(row.stageResistances).map(([id, stage]) => [
        id,
        {
          ...pick(stage, "enemyLevel", "enemyBaseDef"),
          ...(stage.resistances && {
            resistances: pick(
              stage.resistances,
              "glacio",
              "fusion",
              "electro",
              "aero",
              "spectro",
              "havoc"
            ),
          }),
        },
      ])
    ),
  };
}

function guide(row: MetaGuide) {
  return {
    ...pick(
      row,
      "resonatorSlug",
      "source",
      "patchVersion",
      "scrapedAt",
      "erThreshold",
      "summaryNotes"
    ),
    recommendedSets: [...row.recommendedSets],
    substatPriority: [...row.substatPriority],
    topWeapons: row.topWeapons.map((w) => pick(w, "slug", "relativePct")),
    synergies: [...row.synergies],
    tierRatings: pick(row.tierRatings, "endgame", "whimperingWastes", "value"),
  };
}

function endgame(
  data: AccountDiagnostic,
  input: AccountDiagnostic,
  missing: string[]
) {
  const active: NonNullable<AccountDiagnostic["activeEndgame"]> = {};
  for (const key of [
    "towerOfAdversity",
    "whimperingWastes",
    "doubledPawnsMatrix",
  ] as const) {
    const row = input.activeEndgame?.[key];
    if (row) {
      active[key] = cycle(row);
    }
  }
  if (Object.keys(active).length) {
    data.activeEndgame = active;
  } else {
    missing.push("activeEndgame");
  }
  if (input.builds?.length) {
    data.builds = input.builds.map((row) => ({
      ...pick(
        row,
        "resonatorId",
        "level",
        "resonanceChain",
        "weaponId",
        "weaponRank",
        "mainEchoId",
        "scenarioId",
        "dps"
      ),
      sonatas: Object.fromEntries(
        Object.entries(row.sonatas).filter(
          ([id, count]) =>
            Number.isInteger(Number(id)) && typeof count === "number"
        )
      ),
      finalStats: row.finalStats.map((stat) => pick(stat, "key", "value")),
      unknownFields: [...row.unknownFields],
    }));
  }
  if (input.squadDiagnostics?.length) {
    data.squadDiagnostics = input.squadDiagnostics.map((row) => ({
      ...pick(
        row,
        "currentDps",
        "optimalConflictFreeDps",
        "stageBuffsNotCalculated",
        "dpsGainPct"
      ),
      team: [...row.team],
      bottlenecks: row.bottlenecks.map((b) =>
        pick(
          b,
          "resonator",
          "issue",
          "current",
          "target",
          "instanceId",
          "deltaPct"
        )
      ),
      recommendedSwaps: row.recommendedSwaps.map((s) =>
        pick(s, "itemKind", "instanceId", "from", "to", "toSlot")
      ),
      searchLimits: pick(row.searchLimits, "exhaustive", "shortlistSize"),
    }));
  }
  if (!(data.builds || data.squadDiagnostics)) {
    missing.push("builds or squadDiagnostics");
  }
}

function pulls(
  data: AccountDiagnostic,
  input: AccountDiagnostic,
  missing: string[]
) {
  if (
    input.roster &&
    (input.roster.ownedIds.length || input.roster.targetIds.length)
  ) {
    data.roster = {
      ownedIds: [...input.roster.ownedIds],
      targetIds: [...input.roster.targetIds],
    };
  } else {
    missing.push("roster");
  }
  if (input.conveneState?.length) {
    data.conveneState = input.conveneState.map((row) =>
      pick(row, "cardPoolType", "pity", "pityExact", "guaranteed")
    );
  } else {
    missing.push("conveneState");
  }
  if (input.confirmedBanners) {
    data.confirmedBanners = input.confirmedBanners.map((row) => ({
      ...pick(
        row,
        "cardPoolType",
        "startsAt",
        "startsBasis",
        "endsAt",
        "endsBasis"
      ),
      featuredIds: [...row.featuredIds],
    }));
  } else {
    missing.push("confirmedBanners");
  }
}

function farming(
  data: AccountDiagnostic,
  input: AccountDiagnostic,
  missing: string[]
) {
  if (input.waveplateRoiRanking?.length) {
    data.waveplateRoiRanking = input.waveplateRoiRanking.map((row) => ({
      ...pick(
        row,
        "rank",
        "dpsGainPer60Wp",
        "remainingWaveplates",
        "deterministic"
      ),
      action: target(row.action),
    }));
  } else {
    missing.push("waveplateRoiRanking");
  }
  if (input.budget?.days === 7 && input.budget.schedule.length) {
    data.budget = {
      ...pick(input.budget, "waveplatesPerDay", "days"),
      schedule: input.budget.schedule.map((row) => ({
        ...pick(row, "day", "waveplates"),
        action: target(row.action),
      })),
    };
  } else {
    missing.push("budget");
  }
}

export function estimatedTokens(data: AccountDiagnostic) {
  return Math.ceil(new TextEncoder().encode(JSON.stringify(data)).length / 3);
}

function shorten(data: AccountDiagnostic) {
  for (const key of [
    "relevantMetaGuides",
    "waveplateRoiRanking",
    "topUnrolledEchoCandidates",
  ] as const) {
    const rows = data[key];
    if (!rows) {
      continue;
    }
    const min = key === "relevantMetaGuides" ? 0 : 1;
    while (rows.length > min && estimatedTokens(data) > 4500) {
      rows.pop();
      if (!data.coverage.truncatedFields.includes(key)) {
        data.coverage.truncatedFields.push(key);
      }
    }
  }
}

// Input is the Rust projection plus the browser's active cycles, confirmed banners
// and attributed guides. Resolve guide slugs against the current bundle.
export function diagnostic(
  action: PlannerAction,
  input: AccountDiagnostic,
  slugs: ReadonlyMap<number, string> = new Map()
) {
  const missing: string[] = [];
  const { coverage } = input;
  const data: AccountDiagnostic = {
    schemaVersion: input.schemaVersion,
    patch: input.patch,
    coverage: {
      unknownFields: [...coverage.unknownFields],
      poolsWithGaps: action === "pulls" ? [...coverage.poolsWithGaps] : [],
      unknownMaterials:
        action === "farming" ? [...coverage.unknownMaterials] : [],
      truncatedFields: [...coverage.truncatedFields],
    },
  };
  switch (action) {
    case "farming":
      farming(data, input, missing);
      break;
    case "cleanup":
      if (input.topUnrolledEchoCandidates?.length) {
        data.topUnrolledEchoCandidates = input.topUnrolledEchoCandidates.map(
          (row) => ({
            ...pick(
              row,
              "instanceId",
              "sonata",
              "level",
              "bestFit",
              "verdict",
              "locked"
            ),
            nextTune: pick(row.nextTune, ...tuningKeys),
            fullTuning: pick(
              row.fullTuning,
              ...tuningKeys,
              "upgradeProbabilityStandardError",
              "expectedGainPctStandardError"
            ),
          })
        );
      } else {
        missing.push("topUnrolledEchoCandidates");
      }
      break;
    case "endgame":
      endgame(data, input, missing);
      break;
    case "pulls":
      pulls(data, input, missing);
      break;
    default:
      throw new Error("Unknown planner action");
  }
  if ((action === "endgame" || action === "pulls") && input.roster) {
    const allowed = new Set(
      [...input.roster.ownedIds, ...input.roster.targetIds].map((id) =>
        slugs.get(id)
      )
    );
    const guides = input.relevantMetaGuides
      ?.filter(
        (row) =>
          row.patchVersion === input.patch && allowed.has(row.resonatorSlug)
      )
      .map(guide);
    if (guides?.length) {
      data.relevantMetaGuides = guides;
    }
  }
  shorten(data);
  return { data, missing };
}
