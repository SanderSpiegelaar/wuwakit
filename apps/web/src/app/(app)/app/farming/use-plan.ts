// @effect-diagnostics unstableApiUsage:off
import { RegistryContext } from "@effect/atom-react";
import { Effect } from "effect";
import { use, useEffect, useId, useState } from "react";
import type { Patch } from "@/game-data/cache";
import { runtime } from "@/lib/runtime";
import { Solver } from "@/workers/solver-client";
import type { MaterialBalance } from "../../../../../../../packages/shared-types/src/generated/MaterialBalance";
import type { Scenario } from "../../../../../../../packages/shared-types/src/generated/Scenario";
import type { WaveplatePlan } from "../../../../../../../packages/shared-types/src/generated/WaveplatePlan";

export function scheduleRequest(
  scenario: Scenario,
  balances: MaterialBalance[],
  waveplatesPerDay: number,
  days: number
) {
  return {
    kind: "schedule" as const,
    squads: [{ scenario: scenario.id, stage: null, weight: 1 }],
    balances,
    waveplatesPerDay,
    days,
  };
}

export function usePlan(
  patch: Patch,
  scenario: Scenario,
  account: string,
  balances: MaterialBalance[],
  waveplatesPerDay?: number,
  days?: number
) {
  const key = useId();
  const registry = use(RegistryContext);
  const [answer, setAnswer] = useState<{
    account: string;
    balances: MaterialBalance[];
    plan: WaveplatePlan | null;
    days: number;
    waveplatesPerDay: number;
  }>();
  useEffect(() => {
    if (!(days && waveplatesPerDay)) {
      return;
    }
    const controller = new AbortController();
    function finish(plan: WaveplatePlan | null) {
      if (!controller.signal.aborted && days && waveplatesPerDay) {
        setAnswer({ account, balances, days, waveplatesPerDay, plan });
      }
    }
    runtime
      .runPromise(
        Effect.flatMap(Solver, (solver) =>
          solver.solve(
            key,
            patch,
            {
              account,
              requested: scenario.resonatorIds,
              request: scheduleRequest(
                scenario,
                balances,
                waveplatesPerDay,
                days
              ),
            },
            registry
          )
        ),
        { signal: controller.signal }
      )
      .then(
        ({ result }) => finish(result),
        () => finish(null)
      );
    return () => controller.abort();
  }, [
    account,
    balances,
    days,
    key,
    patch,
    registry,
    scenario,
    waveplatesPerDay,
  ]);
  if (
    answer &&
    answer.account === account &&
    answer.balances === balances &&
    answer.days === days &&
    answer.waveplatesPerDay === waveplatesPerDay
  ) {
    return answer.plan;
  }
}
