import { transfer, wrap } from "comlink";
import { Effect } from "effect";
import type { TuningOddsRequest } from "../../../../packages/shared-types/src/generated/TuningOddsRequest";
import { fetchBundleBytes } from "../game-data/load";
import type { SolverApi } from "./solver.worker";

// Public pages have no account runtime or active Convex patch. Keep this session
// scoped to the calculator and its pinned, tuning-only patch.
export function openCalculator() {
  const worker = new Worker(new URL("./solver.worker.ts", import.meta.url), {
    type: "module",
  });
  const solver = wrap<SolverApi>(worker);
  const controller = new AbortController();
  const crashed = new Promise<never>((_, reject) => {
    const crash = () => reject(new Error("Worker unavailable"));
    worker.onerror = crash;
    worker.onmessageerror = crash;
  });
  const load = Effect.tryPromise(async (signal) => {
    const bytes = await fetchBundleBytes("/site/tuning-4.0.json", signal);
    await solver.loadBundle(transfer(bytes, [bytes]));
  }).pipe(Effect.timeout("30 seconds"));
  const ready = Promise.race([
    Effect.runPromise(load, { signal: controller.signal }),
    crashed,
  ]);
  return {
    async calculate(request: TuningOddsRequest) {
      await ready;
      return Promise.race([solver.tuningOdds(request), crashed]);
    },
    close() {
      controller.abort();
      worker.terminate();
    },
  };
}
