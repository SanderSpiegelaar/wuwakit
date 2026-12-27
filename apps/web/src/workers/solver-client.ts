// @effect-diagnostics unstableApiUsage:off
import { Context, Data, Effect } from "effect";
import type { AtomRegistry } from "effect/reactivity";
import { Atom } from "effect/reactivity";
import type { BuildResult } from "../../../../packages/shared-types/src/generated/BuildResult";
import type { ScenarioResult } from "../../../../packages/shared-types/src/generated/ScenarioResult";
import type { SolverRequest } from "../../../../packages/shared-types/src/generated/SolverRequest";
import type { TuningResult } from "../../../../packages/shared-types/src/generated/TuningResult";
import type { UnknownField } from "../../../../packages/shared-types/src/generated/UnknownField";
import type { WosDocument } from "../../../../packages/shared-types/src/generated/WosDocument";
import type { Patch } from "../game-data/cache";

export interface BuildSheet {
  atk: number;
  critDmg: number;
  critRate: number;
  critShortfall: boolean;
  def: number;
  energyRegen: number;
  erShortfall: boolean;
  hp: number;
  score: number;
}

export interface Input {
  account: string;
  compare?: boolean;
  request: SolverRequest | null;
  requested: number[];
}

export type Solution =
  | { document: WosDocument; gaps: UnknownField[]; result: null }
  | {
      gaps: UnknownField[];
      comparison?: {
        current: BuildSheet | null;
        proposed: BuildSheet;
        missing: number[];
        gaps: UnknownField[];
      };
      result: ScenarioResult | BuildResult | TuningResult;
    };

export type Step = { progress: number } | Solution;

export class SolverError extends Data.TaggedError("SolverError")<{
  message: string;
  cause?: unknown;
}> {}

export interface Connection {
  cancel: () => Promise<void>;
  loadBundle: (bytes: ArrayBuffer) => Promise<ArrayBuffer>;
  start: (input: Input) => Promise<Step>;
  step: () => Promise<Step>;
  terminate: () => void;
}

export const progress = Atom.family((_: string) =>
  Atom.make<number | null>(null)
);

interface Job {
  finish: (value: Solution | SolverError) => void;
  input: Input;
  report: (value: number | null) => void;
  sequence: number;
}

export function solverClient(connect: (crash: () => void) => Connection) {
  const queue = new Map<string, Job>();
  let sequence = 0;
  let active: { patch: Patch; worker: ReturnType<typeof stage> } | undefined;

  function stop(reason: string) {
    for (const job of queue.values()) {
      job.report(null);
      job.finish(new SolverError({ message: reason }));
    }
    queue.clear();
  }

  function stage(initial: ArrayBuffer) {
    let bytes = initial;
    let connection: Connection | undefined;
    let ready: Promise<Connection> | undefined;
    let crashed: () => void = () => undefined;
    function open(buffer: ArrayBuffer) {
      let fail: (error: Error) => void;
      const failed = new Promise<never>((_, reject) => {
        fail = reject;
      });
      function crash() {
        if (connection !== current) {
          return;
        }
        current.terminate();
        connection = undefined;
        ready = undefined;
        fail(new Error("Solver crashed"));
        if (active?.worker === worker) {
          stop("Solver crashed");
        }
      }
      const current = connect(crash);
      connection = current;
      crashed = crash;
      return Promise.race([current.loadBundle(buffer), failed]).then(
        (verified) => {
          bytes = verified;
          return current;
        },
        (error) => {
          crash();
          throw error;
        }
      );
    }
    const worker = {
      async prepare() {
        ready = open(bytes);
        await ready;
        return bytes;
      },
      session() {
        ready ??= open(bytes.slice(0));
        return ready;
      },
      activate(patch: Patch) {
        if (queue.size) {
          active?.worker.cancel();
        }
        stop("Bundle changed");
        active = { patch, worker };
      },
      terminate() {
        connection?.terminate();
        connection = undefined;
        if (active?.worker === worker) {
          active = undefined;
          stop("Bundle closed");
        }
      },
      cancel() {
        const current = connection;
        current?.cancel().catch(() => {
          if (current === connection) {
            crashed();
          }
        });
      },
      failed(error: unknown) {
        // A Rust panic leaves the session locked, so only a new worker can continue.
        if (error instanceof Error && error.name === "RuntimeError") {
          crashed();
        }
      },
    };
    return worker;
  }

  // Rust has one cursor. Only the first live job may advance it.
  async function pump() {
    const first = queue.entries().next().value;
    if (!(first && active)) {
      return;
    }
    const [key, job] = first;
    const { worker } = active;
    const current = () => queue.get(key)?.sequence === job.sequence;
    try {
      const session = await worker.session();
      if (!current()) {
        return;
      }
      let step = await session.start(job.input);
      while (current() && "progress" in step) {
        job.report(step.progress);
        // biome-ignore lint/performance/noAwaitInLoops: Each step advances the same Rust cursor.
        step = await session.step();
      }
      if (current() && "result" in step) {
        job.finish(step);
      }
    } catch (error) {
      worker.failed(error);
      if (current()) {
        job.finish(new SolverError({ message: "Solver failed", cause: error }));
      }
    } finally {
      if (current()) {
        queue.delete(key);
        job.report(null);
        void pump();
      }
    }
  }

  function remove(key: string, job: Job) {
    if (queue.get(key) !== job) {
      return;
    }
    const running = queue.keys().next().value === key;
    queue.delete(key);
    job.report(null);
    if (running) {
      active?.worker.cancel();
      void pump();
    }
  }

  return {
    async prepare(bytes: ArrayBuffer) {
      const worker = stage(bytes);
      try {
        return { bytes: await worker.prepare(), worker };
      } catch (error) {
        worker.terminate();
        throw error;
      }
    },
    solve(
      key: string,
      patch: Patch,
      input: Input,
      registry: AtomRegistry.AtomRegistry
    ) {
      return Effect.callback<Solution, SolverError>((resume) => {
        if (
          active?.patch.hash !== patch.hash ||
          active.patch.version !== patch.version
        ) {
          return resume(
            Effect.fail(new SolverError({ message: "Bundle unavailable" }))
          );
        }
        const previous = queue.get(key);
        if (previous) {
          remove(key, previous);
          previous.finish(new SolverError({ message: "Superseded" }));
        }
        sequence += 1;
        const job: Job = {
          sequence,
          input,
          report: (value) => registry.set(progress(key), value),
          finish: (value) =>
            resume(
              value instanceof SolverError
                ? Effect.fail(value)
                : Effect.succeed(value)
            ),
        };
        queue.set(key, job);
        if (queue.size === 1) {
          void pump();
        }
        return Effect.sync(() => remove(key, job));
      });
    },
  };
}

export const Solver =
  Context.Service<Pick<ReturnType<typeof solverClient>, "solve">>("web/Solver");
