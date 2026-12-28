// @effect-diagnostics unstableApiUsage:off
import { Context, Data, Effect } from "effect";
import type { AtomRegistry } from "effect/reactivity";
import { Atom } from "effect/reactivity";
import type { AccountDiagnostic } from "../../../../packages/shared-types/src/generated/AccountDiagnostic";
import type { AccountExport } from "../../../../packages/shared-types/src/generated/AccountExport";
import type { Bottleneck } from "../../../../packages/shared-types/src/generated/Bottleneck";
import type { BuildResult } from "../../../../packages/shared-types/src/generated/BuildResult";
import type { ConveneState } from "../../../../packages/shared-types/src/generated/ConveneState";
import type { EchoRolls } from "../../../../packages/shared-types/src/generated/EchoRolls";
import type { GameDataBundle } from "../../../../packages/shared-types/src/generated/GameDataBundle";
import type { ImportPlan } from "../../../../packages/shared-types/src/generated/ImportPlan";
import type { MultiTeamResult } from "../../../../packages/shared-types/src/generated/MultiTeamResult";
import type { ResonatorDamage } from "../../../../packages/shared-types/src/generated/ResonatorDamage";
import type { ScenarioResult } from "../../../../packages/shared-types/src/generated/ScenarioResult";
import type { SkillDamage } from "../../../../packages/shared-types/src/generated/SkillDamage";
import type { SolverRequest } from "../../../../packages/shared-types/src/generated/SolverRequest";
import type { TuningOdds } from "../../../../packages/shared-types/src/generated/TuningOdds";
import type { TuningOddsRequest } from "../../../../packages/shared-types/src/generated/TuningOddsRequest";
import type { TuningResult } from "../../../../packages/shared-types/src/generated/TuningResult";
import type { UnknownField } from "../../../../packages/shared-types/src/generated/UnknownField";
import type { WaveplatePlan } from "../../../../packages/shared-types/src/generated/WaveplatePlan";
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
  resonators: ResonatorDamage[];
  score: number;
  skills: SkillDamage[];
}

export interface Input<R extends SolverRequest | null = SolverRequest | null> {
  account: string;
  compare?: boolean;
  planner?:
    | { action: "endgame"; resonatorId?: number }
    | { action: "farming" }
    | { action: "cleanup"; remaining: string[] };
  pullHistory?: string;
  request: R;
  requested: number[];
}

interface Results {
  applyImport: WosDocument;
  bottlenecks: Bottleneck[];
  evaluate: ScenarioResult;
  export: AccountExport;
  import: ImportPlan;
  ranking: WaveplatePlan;
  reviewImport: ImportPlan;
  schedule: WaveplatePlan;
  search: BuildResult;
  teamSearch: MultiTeamResult;
  tune: TuningResult;
}

export type Solution<R extends SolverRequest | null = SolverRequest | null> =
  R extends SolverRequest
    ? {
        gaps: UnknownField[];
        diagnostic?: AccountDiagnostic;
        failedEchoes?: number;
        comparison?: {
          bottlenecks?: Bottleneck[];
          current: BuildSheet | null;
          proposed: BuildSheet;
          missing: number[];
          gaps: UnknownField[];
          rolls: EchoRolls[];
        };
        result: Results[R["kind"]];
      }
    : {
        diagnostic?: AccountDiagnostic;
        document: WosDocument;
        gaps: UnknownField[];
        result: null;
      };

export type Step = { progress: number } | Solution;

export class SolverError extends Data.TaggedError("SolverError")<{
  message: string;
  cause?: unknown;
}> {}

export interface Connection {
  cancel: () => Promise<void>;
  loadBundle: (bytes: ArrayBuffer) => Promise<ArrayBuffer>;
  pity: (history: string) => Promise<ConveneState>;
  start: (input: Input) => Promise<Step>;
  step: (keepBest: boolean) => Promise<Step>;
  terminate: () => void;
  tuningOdds: (request: TuningOddsRequest) => Promise<TuningOdds>;
}

type SessionRead<T> = (
  session: Pick<Connection, "pity" | "tuningOdds">
) => Promise<T>;

export const progress = Atom.family((_: string) =>
  Atom.make<number | null>(null)
);

interface Job {
  finish: (value: Solution | SolverError) => void;
  input: Input;
  keepBest: boolean;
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
    let parsed: GameDataBundle | undefined;
    let connection: Connection | undefined;
    let ready: Promise<Connection> | undefined;
    let lost: Promise<never>;
    let lose: (error: Error) => void = () => undefined;
    let crashed: () => void = () => undefined;
    function open(buffer: ArrayBuffer) {
      const failed = new Promise<never>((_, reject) => {
        lose = reject;
      });
      // Closing after a failed start has nobody left to tell.
      failed.catch(() => undefined);
      function crash() {
        if (connection !== current) {
          return;
        }
        current.terminate();
        connection = undefined;
        ready = undefined;
        lose(new Error("Solver crashed"));
        if (active?.worker === worker) {
          stop("Solver crashed");
        }
      }
      lost = failed;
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
      bundle(): GameDataBundle {
        // About 8 MB of JSON, read again on every synced account change.
        parsed ??= JSON.parse(
          new TextDecoder().decode(bytes)
        ) as GameDataBundle;
        return parsed;
      },
      async read<T>(query: SessionRead<T>) {
        const current = await worker.session();
        return Promise.race([query(current), lost]);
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
        lose(new Error("Bundle closed"));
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
    const attempt = job.sequence;
    const current = () => queue.get(key)?.sequence === attempt;
    try {
      const session = await worker.session();
      if (!current()) {
        return;
      }
      let step = await session.start(job.input);
      while (current() && "progress" in step) {
        job.report(step.progress);
        // biome-ignore lint/performance/noAwaitInLoops: Each step advances the same Rust cursor.
        step = await session.step(job.keepBest);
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

  function enqueue(key: string, job: Job) {
    const first = queue.values().next().value;
    queue.set(key, job);
    // A Tune can be restarted between Rust steps. Never interrupt a search
    // or import. Keep the original callback and abort handle for the retry.
    const foreground = job.input.request?.kind !== "tune";
    const interrupt = foreground && first?.input.request?.kind === "tune";
    if (foreground) {
      for (const [id, queued] of Array.from(queue)) {
        if (queued.input.request?.kind === "tune") {
          queue.delete(id);
          queue.set(id, queued);
        }
      }
    }
    if (interrupt) {
      sequence += 1;
      first.sequence = sequence;
      first.report(null);
      active?.worker.cancel();
    }
    if (interrupt || queue.size === 1) {
      void pump();
    }
  }

  function solve<R extends SolverRequest | null>(
    key: string,
    patch: Patch,
    input: Input<R>,
    registry: AtomRegistry.AtomRegistry
  ): Effect.Effect<Solution<R>, SolverError>;
  function solve(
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
        keepBest: false,
        input,
        report: (value) => registry.set(progress(key), value),
        finish: (value) =>
          resume(
            value instanceof SolverError
              ? Effect.fail(value)
              : Effect.succeed(value)
          ),
      };
      enqueue(key, job);
      return Effect.sync(() => remove(key, job));
    });
  }

  // These session reads leave the search cursor untouched.
  function read<T>(patch: Patch, message: string, query: SessionRead<T>) {
    const current = active;
    if (
      current?.patch.hash !== patch.hash ||
      current.patch.version !== patch.version
    ) {
      return Effect.fail(new SolverError({ message: "Bundle unavailable" }));
    }
    return Effect.tryPromise({
      try: () => current.worker.read(query),
      catch: (cause) => {
        current.worker.failed(cause);
        return new SolverError({ message, cause });
      },
    });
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
    // The verified bytes stay in memory, so this works when browser storage fails.
    bundle(patch: Patch) {
      const current = active;
      return current?.patch.hash === patch.hash
        ? Effect.sync(() => current.worker.bundle())
        : Effect.fail(new SolverError({ message: "Bundle unavailable" }));
    },
    pity(patch: Patch, history: string) {
      return read(patch, "Pity unavailable", (session) =>
        session.pity(history)
      );
    },
    tuningOdds(patch: Patch, request: TuningOddsRequest) {
      return read(patch, "Tuning unavailable", (session) =>
        session.tuningOdds(request)
      );
    },
    solve,
    stopTeamSearch(key: string) {
      const job = queue.get(key);
      if (job?.input.request?.kind === "teamSearch") {
        job.keepBest = true;
      }
    },
  };
}

export const Solver =
  Context.Service<
    Pick<
      ReturnType<typeof solverClient>,
      "bundle" | "pity" | "tuningOdds" | "solve" | "stopTeamSearch"
    >
  >("web/Solver");
