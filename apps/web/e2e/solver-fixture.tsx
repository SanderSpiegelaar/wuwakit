// @effect-diagnostics unstableApiUsage:off
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Effect } from "effect";
import { use, useState } from "react";
import type { Patch } from "@/game-data/cache";
import { runtime } from "@/lib/runtime";
import type { Input } from "@/workers/solver-client";
import { progress, Solver } from "@/workers/solver-client";

export function SolverFixture({ patch }: { patch: Patch }) {
  const registry = use(RegistryContext);
  const completed = useAtomValue(progress("fixture"));
  const [result, setResult] = useState("");
  const [controller, setController] = useState<AbortController>();
  function run({
    stopAfterProgress,
    ...input
  }: Input & { stopAfterProgress?: boolean }) {
    const next = new AbortController();
    const unsubscribe = stopAfterProgress
      ? registry.subscribe(progress("fixture"), (value) => {
          if (value !== null) {
            runtime.runSync(
              Effect.map(Solver, (solver) => solver.stopTeamSearch("fixture"))
            );
          }
        })
      : undefined;
    setController(next);
    setResult("");
    runtime
      .runPromise(
        Effect.flatMap(Solver, (solver) =>
          solver.solve("fixture", patch, input, registry)
        ),
        { signal: next.signal }
      )
      .finally(unsubscribe)
      .then(
        (value) => setResult(JSON.stringify(value)),
        (error) => setResult(next.signal.aborted ? "Cancelled" : String(error))
      );
  }
  return (
    <>
      <input
        aria-label="Solver fixture"
        className="block w-full"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          if (file) {
            run(JSON.parse(await file.text()));
          }
        }}
        type="file"
      />
      {completed !== null && (
        <button onClick={() => controller?.abort()} type="button">
          Cancel search
        </button>
      )}
      <output data-testid="solution">{result}</output>
    </>
  );
}
