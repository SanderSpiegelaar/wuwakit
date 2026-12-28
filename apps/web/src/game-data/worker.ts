import { transfer, wrap } from "comlink";
import { Layer } from "effect";
import type { SolverApi } from "../workers/solver.worker";
import { Solver, solverClient } from "../workers/solver-client";
import { BundleWorker } from "./load";

// Promote the loader's verified worker, so every view shares its already parsed session.
const client = solverClient((crash) => {
  const worker = new Worker(
    new URL("../workers/solver.worker.ts", import.meta.url),
    { type: "module" }
  );
  worker.onerror = crash;
  worker.onmessageerror = crash;
  const solver = wrap<SolverApi>(worker);
  return {
    loadBundle: (bytes) => solver.loadBundle(transfer(bytes, [bytes])),
    pity: (history) => solver.pity(history),
    tuningOdds: (request) => solver.tuningOdds(request),
    start: (input) => solver.start(input),
    step: (keepBest) => solver.step(keepBest),
    cancel: () => solver.cancel(),
    terminate: () => worker.terminate(),
  };
});

export const bundleWorker = Layer.merge(
  Layer.succeed(BundleWorker, client),
  Layer.succeed(Solver, client)
);
