// @effect-diagnostics unstableApiUsage:off
import { RegistryContext } from "@effect/atom-react";
import { Effect } from "effect";
import { use, useId, useState } from "react";
import type { Patch } from "@/game-data/cache";
import { runtime } from "@/lib/runtime";
import type { SolverError } from "@/workers/solver-client";
import { Solver } from "@/workers/solver-client";
import type { SolverRequest } from "../../../../../../../packages/shared-types/src/generated/SolverRequest";
import type { ValidationError } from "../../../../../../../packages/shared-types/src/generated/ValidationError";

export function issues(errors: ValidationError[]) {
  return errors.map(({ path, message }) => `${path} · ${message}`).join("\n");
}

export function failure(
  error: { cause?: unknown } | string,
  action = "convert JSON"
) {
  if (typeof error === "string") {
    return error;
  }
  const { cause } = error;
  if (Array.isArray(cause)) {
    return issues(cause);
  }
  if (
    cause &&
    typeof cause === "object" &&
    "path" in cause &&
    "message" in cause
  ) {
    return `${cause.path} · ${cause.message}`;
  }
  return `Could not ${action}. Check the game data and try again.`;
}

export function useConversion<T>(patch: Patch) {
  const registry = use(RegistryContext);
  const key = useId();
  const [state, setState] = useState<{
    busy?: boolean;
    error?: string;
    result?: T;
  }>({});
  function solve<
    R extends Extract<SolverRequest, { kind: "export" | "import" }>,
  >(account: string, request: R) {
    return Effect.flatMap(Solver, (solver) =>
      solver.solve(key, patch, { account, requested: [], request }, registry)
    );
  }
  function run(
    action: Effect.Effect<T, SolverError | string, typeof Solver.Service>
  ) {
    setState({ busy: true });
    runtime
      .runPromise(
        action.pipe(
          Effect.match({
            onFailure: (error) => ({ error: failure(error) }),
            onSuccess: (result) => ({ result }),
          })
        )
      )
      .then(setState);
  }
  return { ...state, run, solve, reset: () => setState({}) };
}
