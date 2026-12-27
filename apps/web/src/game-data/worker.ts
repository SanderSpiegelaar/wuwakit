import { transfer, wrap } from "comlink";
import { Layer } from "effect";
import type { SolverApi } from "../workers/solver.worker";
import { BundleWorker } from "./load";

export const bundleWorker = Layer.succeed(BundleWorker, {
  async prepare(bytes) {
    // Stage in a separate worker so rejected or superseded loads cannot replace the live session.
    const worker = new Worker(
      new URL("../workers/solver.worker.ts", import.meta.url),
      { type: "module" }
    );
    try {
      const failed = new Promise<never>((_, reject) => {
        const fail = () => reject(new Error("Solver failed to load"));
        worker.onerror = fail;
        worker.onmessageerror = fail;
      });
      const solver = wrap<SolverApi>(worker);
      const verified = await Promise.race([
        solver.loadBundle(transfer(bytes, [bytes])),
        failed,
      ]);
      return { bytes: verified, worker };
    } catch (error) {
      worker.terminate();
      throw error;
    }
  },
});
