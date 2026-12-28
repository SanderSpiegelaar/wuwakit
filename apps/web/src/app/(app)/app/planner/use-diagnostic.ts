// @effect-diagnostics unstableApiUsage:off
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Effect } from "effect";
import { use, useEffect, useId, useMemo, useState } from "react";
import { useAccount } from "@/account";
import type { PlannerAction } from "@/ai/diagnostic";
import { diagnostic } from "@/ai/diagnostic";
import type { Patch } from "@/game-data/cache";
import { runtime } from "@/lib/runtime";
import { progress, Solver } from "@/workers/solver-client";
import type { GameDataBundle } from "../../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { MaterialBalance } from "../../../../../../../packages/shared-types/src/generated/MaterialBalance";
import { savedCost } from "../../echo-cost";
import { scheduleRequest } from "../farming/use-plan";
import { candidates } from "./candidates";
import type { Selection } from "./endgame";
import { endgameInput } from "./endgame";

export type Action = PlannerAction;
const noGaps: ReturnType<typeof useAccount>["gaps"] = [];
export const members = [1306, 1204, 1503];
const messages = {
  endgame:
    "No result for this stage. Check your gear and Echo cost limit, or choose one build.",
  farming:
    "The upgrade ranking or seven-day schedule is unavailable. Check equipped weapons, levels and Forte details. Some upgrades have no known drop rates.",
  cleanup:
    "No upgrade chances available. Check Echo stats and equipped weapons.",
};

function skipMessage(count: number) {
  return count === 1
    ? "Skipped 1 Echo with missing or invalid details."
    : `Skipped ${count} Echoes with missing or invalid details.`;
}
function prepare(
  bundle: GameDataBundle,
  account: string,
  records: ReturnType<typeof useAccount>["records"],
  action: Exclude<Action, "pulls">,
  balances: MaterialBalance[],
  daily: number | undefined,
  costLimit: number,
  issues: ReturnType<typeof useAccount>["gaps"],
  selection?: Selection
) {
  const scenario = bundle.scenarios.find(
    (s) =>
      s.resonatorIds.length === 3 &&
      members.every((id) => s.resonatorIds.includes(id))
  );
  if (!scenario) {
    return "This patch has no supported squad scenario.";
  }
  const requested = scenario.resonatorIds.filter(
    (id) =>
      records.resonators.some((r) => r.resonatorId === id) &&
      !issues.some(
        ({ record }) => record.kind === "resonator" && record.id === id
      )
  );
  if (action === "endgame") {
    if (!selection) {
      return "Choose an active stage and a supported build.";
    }
    return endgameInput(bundle, account, requested, costLimit, selection);
  }
  if (action === "farming") {
    const missing = scenario.resonatorIds.filter(
      (id) =>
        !(
          requested.includes(id) &&
          records.weapons.some((w) => w.equippedBy === id)
        )
    );
    if (missing.length) {
      return `Add levels, Forte details and an equipped weapon for ${missing.map((id) => bundle.entities.resonators.find((r) => r.id === id)?.entity.names.en ?? id).join(", ")}.`;
    }
    if (!daily) {
      return "Enter your daily Waveplate budget.";
    }
    return {
      account,
      requested,
      request: scheduleRequest(scenario, balances, daily, 7),
      planner: { action },
    };
  }
  if (!requested.length) {
    return "Add a supported Resonator with levels and Forte details.";
  }
  const ids = new Set(bundle.entities.echoes.map((e) => e.id));
  const {
    ids: [instanceId, ...remaining],
    skipped,
  } = candidates(records.echoes, ids, issues);
  if (!instanceId) {
    if (skipped) {
      return skipMessage(skipped);
    }
    return "Add a five-star Echo with open slots, level, Sonata, cost, main stat and revealed substats.";
  }
  return {
    account,
    requested,
    request: { kind: "tune" as const, instanceId, costLimit, shortlist: 5 },
    planner: { action, remaining },
    skipped,
  };
}

export function useDiagnostic(
  patch: Patch,
  bundle: GameDataBundle,
  action: Action,
  balances: MaterialBalance[],
  daily?: number,
  selection?: Selection
) {
  const { revision, records, gaps, loading } = useAccount();
  const key = useId();
  const registry = use(RegistryContext);
  const checked = useAtomValue(progress(key));
  const [cost] = useState(savedCost);
  const account =
    revision ??
    JSON.stringify({
      schemaVersion: bundle.requiredWosSchemaVersion,
      patch: bundle.patch,
      ...records,
    });
  const issues = gaps.length ? gaps : noGaps;
  // Identical cycle refreshes must not invalidate an answer or restart a search.
  const selected = JSON.stringify(selection);
  const input = useMemo(
    () =>
      loading || action === "pulls"
        ? undefined
        : prepare(
            bundle,
            account,
            records,
            action,
            balances,
            daily,
            Number(cost),
            issues,
            selected ? JSON.parse(selected) : undefined
          ),
    [
      bundle,
      account,
      records,
      action,
      balances,
      daily,
      cost,
      issues,
      loading,
      selected,
    ]
  );
  const [answer, setAnswer] = useState<
    | {
        input: typeof input;
        failed: number;
        value: ReturnType<typeof diagnostic> | null;
      }
    | undefined
  >(undefined);
  useEffect(() => {
    if (!input || typeof input === "string") {
      return;
    }
    const controller = new AbortController();
    function finish(value: ReturnType<typeof diagnostic> | null, failed = 0) {
      if (!controller.signal.aborted) {
        setAnswer({ input, value, failed });
      }
    }
    runtime
      .runPromise(
        Effect.flatMap(Solver, (solver) =>
          solver.solve<typeof input.request>(key, patch, input, registry)
        ),
        { signal: controller.signal }
      )
      .then(
        (solution) =>
          finish(
            solution.diagnostic
              ? diagnostic(
                  action,
                  "activeEndgame" in input
                    ? {
                        ...solution.diagnostic,
                        activeEndgame: input.activeEndgame,
                      }
                    : solution.diagnostic
                )
              : null,
            "failedEchoes" in solution ? solution.failedEchoes : 0
          ),
        () => finish(null)
      );
    return () => controller.abort();
  }, [input, key, patch, registry, action]);
  const result = answer && answer.input === input ? answer.value : undefined;
  if (action === "pulls") {
    return {};
  }
  if (typeof input === "string") {
    return { message: input };
  }
  if (result === undefined) {
    return {
      message:
        input?.planner.action === "cleanup" && checked !== null
          ? `Checking Echo chances · ${checked} of ${input.planner.remaining.length + 1}. A large bag can take a long time.`
          : "Checking your gear…",
    };
  }
  const skipped =
    (input && "skipped" in input ? (input.skipped ?? 0) : 0) +
    (answer?.failed ?? 0);
  if (!result || result.missing.length) {
    return { message: skipped ? skipMessage(skipped) : messages[action] };
  }
  return {
    data: result.data,
    cost,
    message: skipped ? skipMessage(skipped) : undefined,
  };
}
