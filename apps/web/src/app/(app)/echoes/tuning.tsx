import { Button } from "@workspace/ui/components/button";
import { DetailRow } from "@workspace/ui/components/page-grid";
import { Effect } from "effect";
import Link from "next/link";
import { use, useEffect, useMemo, useState } from "react";
import { calculator } from "@/app/routes";
import type { Patch } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { useBundle } from "@/game-data/use-bundle";
import { runtime } from "@/lib/runtime";
import { Solver } from "@/workers/solver-client";
import { percent } from "@/workers/tuning-example";
import type { EchoItem } from "../../../../../../packages/shared-types/src/generated/EchoItem";
import type { TuningOddsPlan } from "../../../../../../packages/shared-types/src/generated/TuningOddsPlan";
import type { TuningOddsRequest } from "../../../../../../packages/shared-types/src/generated/TuningOddsRequest";
import { nextTune, unavailable } from "./next-tune";

function useOdds(patch?: Patch | null, request?: TuningOddsRequest) {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{
    attempt: number;
    request: TuningOddsRequest;
    plan: TuningOddsPlan | null;
  }>();
  useEffect(() => {
    if (!(request && patch)) {
      return;
    }
    const controller = new AbortController();
    runtime
      .runPromise(
        Effect.flatMap(Solver, (solver) => solver.tuningOdds(patch, request)),
        { signal: controller.signal }
      )
      .then(
        (result) => setAnswer({ attempt, request, plan: result.nextTune }),
        () => {
          if (!controller.signal.aborted) {
            setAnswer({ attempt, request, plan: null });
          }
        }
      );
    return () => controller.abort();
  }, [patch, request, attempt]);
  return {
    plan:
      answer && answer.request === request && answer.attempt === attempt
        ? answer.plan
        : undefined,
    retry: () => setAttempt((n) => n + 1),
  };
}

function cost({ tuners, estimatedExp, estimatedShellCredits }: TuningOddsPlan) {
  const credits =
    estimatedShellCredits === null
      ? "Shell Credits unavailable"
      : `${estimatedShellCredits.toLocaleString("en-US")} Shell Credits`;
  if (!estimatedExp) {
    return `${tuners} Premium Tuners and ${credits}`;
  }
  return `${tuners} Premium Tuners · Estimated ${estimatedExp.toLocaleString("en-US")} Echo EXP and ${credits}`;
}

export function EchoTuning({ item }: { item: EchoItem }) {
  const patch = use(ActivePatch);
  const bundle = useBundle(patch);
  const tune = useMemo(
    () => nextTune(item, patch === null ? null : bundle),
    [item, patch, bundle]
  );
  const { plan, retry } = useOdds(
    patch,
    typeof tune === "object" ? tune?.request : undefined
  );
  if (tune === null) {
    return null;
  }
  if (typeof tune === "string" || plan === null) {
    const message = typeof tune === "string" ? tune : unavailable;
    return (
      <p className="text-muted-foreground mb-5" role="status">
        {message}{" "}
        {plan === null && (
          <Button onClick={retry} variant="link">
            Try again
          </Button>
        )}
      </p>
    );
  }
  if (!(tune && plan)) {
    return (
      <p
        className="text-muted-foreground min-h-34 max-[370px]:min-h-40"
        role="status"
      >
        Calculating chances…
      </p>
    );
  }
  const { slot, unlock, missing } = tune;
  const target = missing
    .map((key) => (key === "crit_rate" ? "Crit. Rate" : "Crit. DMG"))
    .join(" or ");
  return (
    <>
      <div role="status">
        <p className="font-semibold">
          Slot {slot}{" "}
          {tune.request.level >= unlock
            ? "is ready to tune."
            : `opens at +${unlock}.`}
        </p>
        <p className="text-muted-foreground mt-1 mb-5 text-[0.9375rem]">
          {cost(plan)}
        </p>
      </div>
      <DetailRow
        className="border-t"
        title={`Chances for slot ${slot}`}
        value={
          missing.length
            ? `${percent.format(plan.atLeastOne)} for ${target}`
            : "Each remaining substat is equally likely."
        }
      >
        <p>
          Revealed substats cannot repeat. Each remaining substat is equally
          likely.
        </p>
        <Link
          className="text-primary mt-3 inline-block underline underline-offset-4"
          href={calculator.path}
        >
          {calculator.label}
        </Link>
      </DetailRow>
    </>
  );
}
