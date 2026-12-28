// @effect-diagnostics unstableApiUsage:off
import { RegistryContext } from "@effect/atom-react";
import { Effect } from "effect";
import { use, useEffect, useId, useMemo, useState } from "react";
import { useAccount } from "@/account";
import { ActivePatch } from "@/game-data/status";
import { useBundle } from "@/game-data/use-bundle";
import { runtime } from "@/lib/runtime";
import { Solver } from "@/workers/solver-client";
import { savedCost } from "../echo-cost";
import type { Chance, Chances } from "./build-chance";
import {
  bestFit,
  missingChance,
  missingRoster,
  nextVisible,
} from "./build-chance";
import { unavailable } from "./next-tune";

const noGaps: ReturnType<typeof useAccount>["gaps"] = [];
function useComparison() {
  const { records, gaps, loading, revision } = useAccount();
  const patch = use(ActivePatch);
  const bundle = useBundle(patch);
  const [cost] = useState(savedCost);
  const account = useMemo(
    () =>
      !loading && bundle
        ? (revision ??
          JSON.stringify({
            schemaVersion: bundle.requiredWosSchemaVersion,
            patch: bundle.patch,
            ...records,
          }))
        : undefined,
    [records, bundle, loading, revision]
  );
  const issues = gaps.length ? gaps : noGaps;
  const supported = useMemo(
    () =>
      bundle?.resonatorDefaults
        .filter(
          (d) =>
            records.resonators.some((r) => r.resonatorId === d.resonatorId) &&
            !issues.some(
              (g) =>
                g.record.kind === "resonator" && g.record.id === d.resonatorId
            )
        )
        .map((d) => d.resonatorId) ?? [],
    [bundle, records.resonators, issues]
  );
  const input = useMemo(() => {
    if (!(patch && bundle && account && supported.length)) {
      return;
    }
    return {
      patch,
      bundle,
      account,
      requested: supported,
      costLimit: Number(cost),
    };
  }, [patch, bundle, account, supported, cost]);
  const reasons = useMemo(() => {
    const ids = bundle
      ? new Set(bundle.entities.echoes.map((e) => e.id))
      : undefined;
    let reason: string | undefined;
    if (patch === null || bundle === null) {
      reason = unavailable;
    } else if (account && !supported.length) {
      reason = missingRoster;
    }
    const map = new Map<string, Chance>();
    for (const item of records.echoes) {
      const message = missingChance(item, ids) ?? reason;
      if (message) {
        map.set(item.instanceId, message);
      }
    }
    return map;
  }, [bundle, records.echoes, account, supported, patch]);
  return { input, reasons, cost };
}

export function useChances(selected?: string) {
  const { input, reasons, cost } = useComparison();
  const registry = use(RegistryContext);
  const key = useId();
  const [visible, setVisible] = useState<string[]>([]);
  const [answers, setAnswers] = useState<
    | {
        input: typeof input;
        results: Chances;
        updating: boolean;
      }
    | undefined
  >(undefined);
  // Identity includes every gear record, patch and supported Resonator.
  // Hide old answers during render, before cleanup can cancel the old job.
  const current = answers?.input === input ? answers : undefined;
  const chances = current?.results ?? reasons;
  const updating = answers !== undefined && (!current || current.updating);
  const instanceId = nextVisible(visible, chances, selected);
  useEffect(() => {
    if (!(input && instanceId)) {
      return;
    }
    const controller = new AbortController();
    const { patch, account, requested, costLimit, bundle } = input;
    const finish = (value: Chance) => {
      if (!controller.signal.aborted) {
        setAnswers({
          input,
          results: new Map(chances).set(instanceId, value),
          updating,
        });
      }
    };
    runtime
      .runPromise(
        Effect.flatMap(Solver, (solver) =>
          solver.solve(
            key,
            patch,
            {
              account,
              requested,
              // One build's worth of alternatives. Rust also retains worn gear.
              request: { kind: "tune", instanceId, costLimit, shortlist: 5 },
            },
            registry
          )
        ),
        { signal: controller.signal }
      )
      .then(
        (solution) => finish(bestFit(solution.result, bundle)),
        () => finish(unavailable)
      );
    return () => controller.abort();
  }, [input, instanceId, key, registry, chances, updating]);
  return {
    chances,
    cost,
    updating,
    setVisible,
    retry: () => setAnswers(undefined),
  };
}
