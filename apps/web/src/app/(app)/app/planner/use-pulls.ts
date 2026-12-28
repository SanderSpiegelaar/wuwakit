// @effect-diagnostics unstableApiUsage:off
import { RegistryContext } from "@effect/atom-react";
import { Effect } from "effect";
import { use, useEffect, useId, useMemo, useState } from "react";
import { useAccount } from "@/account";
import { diagnostic } from "@/ai/diagnostic";
import { currentBanner, provenStates, schedule } from "@/ai/pulls";
import type { Patch } from "@/game-data/cache";
import { runtime } from "@/lib/runtime";
import { Solver } from "@/workers/solver-client";
import type { AccountDiagnostic } from "../../../../../../../packages/shared-types/src/generated/AccountDiagnostic";
import type { GameDataBundle } from "../../../../../../../packages/shared-types/src/generated/GameDataBundle";

export function usePulls(
  patch: Patch,
  bundle: GameDataBundle,
  history: string | undefined,
  targets: number[]
) {
  const { records, source, loading } = useAccount();
  const registry = use(RegistryContext);
  const key = useId();
  const account =
    history && !loading
      ? JSON.stringify({
          schemaVersion: bundle.requiredWosSchemaVersion,
          patch: bundle.patch,
          ...records,
        })
      : undefined;
  const input = useMemo(
    () =>
      account && history
        ? { account, request: null, requested: [], pullHistory: history }
        : undefined,
    [account, history]
  );
  const [result, setResult] = useState<
    { input: typeof input; data?: AccountDiagnostic } | undefined
  >(undefined);
  useEffect(() => {
    if (!input) {
      return;
    }
    const controller = new AbortController();
    runtime
      .runPromise(
        Effect.flatMap(Solver, (solver) =>
          solver.solve(key, patch, input, registry)
        ),
        { signal: controller.signal }
      )
      .then(
        (solution) => {
          if (!controller.signal.aborted) {
            setResult({ input, data: solution.diagnostic });
          }
        },
        () => {
          if (!controller.signal.aborted) {
            setResult({ input });
          }
        }
      );
    return () => controller.abort();
  }, [key, input, patch, registry]);
  const rows = useMemo(
    () => (history ? schedule(history, bundle.convene) : []),
    [history, bundle]
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const next = Math.min(
      ...rows
        .flatMap((row) => [row.startsAt, row.endsAt])
        .filter((t) => t > now)
    );
    if (!Number.isFinite(next)) {
      return;
    }
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(2_000_000_000, Math.max(0, next - Date.now()))
    );
    return () => clearTimeout(timer);
  }, [now, rows]);
  return useMemo(() => {
    if (source !== "synced") {
      return { message: "Switch to My account to use synced Convene history." };
    }
    if (!history) {
      return {
        message: "Sync your Convene history to see pity and guarantee details.",
      };
    }
    if (!input || result?.input !== input) {
      return { message: "Checking your pull history…" };
    }
    const { data } = result;
    if (!data?.roster) {
      return { message: "Couldn’t calculate pity from this history." };
    }
    const active = rows.filter((row) => currentBanner(row, now));
    const { data: preview, missing } = diagnostic("pulls", {
      ...data,
      roster: { ownedIds: data.roster.ownedIds, targetIds: targets },
      conveneState: provenStates(data.conveneState ?? [], history, active),
      confirmedBanners: active,
    });
    if (!targets.length) {
      return { message: "Choose a target Resonator." };
    }
    if (missing.length) {
      return { message: "No pool history available." };
    }
    return { data: preview };
  }, [source, history, input, result, targets, rows, now]);
}
