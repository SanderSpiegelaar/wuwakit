import { expose, transfer } from "comlink";
import init, { Session } from "wuwakit-wasm";

import type { Bottleneck } from "../../../../packages/shared-types/src/generated/Bottleneck";
import type { ConveneState } from "../../../../packages/shared-types/src/generated/ConveneState";
import type { SolverRequest } from "../../../../packages/shared-types/src/generated/SolverRequest";
import type { TuningOdds } from "../../../../packages/shared-types/src/generated/TuningOdds";
import type { TuningOddsRequest } from "../../../../packages/shared-types/src/generated/TuningOddsRequest";
import type { WosDocument } from "../../../../packages/shared-types/src/generated/WosDocument";
import type { Input, Solution, Step } from "./solver-client";

const ready = init({
  module_or_path: new URL(
    "../../../../crates/wuwa-wasm/pkg/wuwakit_wasm_bg.wasm",
    import.meta.url
  ),
});

let session: Session | undefined;

type Search = Extract<SolverRequest, { kind: "search" }>;
let planner: Input["planner"];
let cleanup: ReturnType<typeof cleanupBatch> | undefined;

// Keep the entire batch on the queued cursor. Yield between Echoes and Rust steps.
function cleanupBatch(
  current: Session,
  request: Extract<SolverRequest, { kind: "tune" }>,
  remaining: string[]
) {
  current.beginCleanup();
  const ids = [request.instanceId, ...remaining];
  let index = 0;
  let failedEchoes = 0;
  let started = false;
  let lastResult: ReturnType<Session["result"]>;
  return (): Step => {
    try {
      if (!started) {
        current.start(JSON.stringify({ ...request, instanceId: ids[index] }));
        started = true;
      }
      if (!current.step(1024)) {
        return { progress: index };
      }
      lastResult = current.result();
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error)) {
        throw error;
      }
      failedEchoes += 1;
    }
    index += 1;
    started = false;
    if (index < ids.length) {
      return { progress: index };
    }
    return {
      result: lastResult ?? { outcome: "noTuningData" },
      gaps,
      failedEchoes,
      diagnostic: lastResult
        ? current.diagnostic('{"action":"cleanup"}')
        : undefined,
    };
  };
}

let comparisonRequest: Search | null = null;
let gaps: Solution["gaps"] = [];

function bottlenecks(
  current: Session,
  search: Search
): Bottleneck[] | undefined {
  const {
    kind: _kind,
    shortlist: _shortlist,
    stage,
    scenario,
    ...member
  } = search;
  if (!scenario) {
    return undefined;
  }
  const request: SolverRequest = {
    kind: "bottlenecks",
    squad: { scenario, stage, weight: 1, overrides: [member] },
  };
  try {
    current.start(JSON.stringify(request));
    if (current.step(1024)) {
      return current.result();
    }
  } catch (error) {
    // A squad validation failure still leaves the single build usable.
    if (!(error && typeof error === "object" && "code" in error)) {
      throw error;
    }
  }
}

function step(keepBest = false): Step {
  if (!session) {
    throw new Error("Bundle unavailable");
  }
  if (cleanup) {
    return cleanup();
  }
  if (keepBest) {
    session.cancel();
  } else if (!session.step(1024)) {
    return {
      progress: session.progress(),
    };
  }
  const result = session.result();
  if (planner) {
    return {
      result,
      gaps,
      diagnostic: session.diagnostic(
        JSON.stringify({ action: planner.action })
      ),
    };
  }
  if (comparisonRequest !== null && result.outcome === "found") {
    const comparison = session.comparison(
      JSON.stringify(comparisonRequest),
      JSON.stringify(result.loadout)
    );
    if (comparison.current && !comparison.missing.length) {
      comparison.bottlenecks = bottlenecks(session, comparisonRequest);
    }
    return { result, gaps, comparison };
  }
  return { result, gaps };
}

const api = {
  async loadBundle(bytes: ArrayBuffer) {
    await ready;
    const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const next = new Session(json);
    session?.free();
    session = next;
    return transfer(bytes, [bytes]);
  },
  tuningOdds(request: TuningOddsRequest): TuningOdds {
    if (!session) {
      throw new Error("Bundle unavailable");
    }
    return session.tuningOdds(JSON.stringify(request));
  },
  pity(history: string): ConveneState {
    if (!session) {
      throw new Error("Bundle unavailable");
    }
    return session.pity(history);
  },
  start({
    account,
    requested,
    request,
    compare,
    pullHistory,
    planner: batch,
  }: Input) {
    if (!session) {
      throw new Error("Bundle unavailable");
    }
    if (request === null) {
      const [document, found]: [WosDocument, Solution["gaps"]] =
        session.inspectAccount(account);
      gaps = found;
      if (pullHistory || batch?.action === "endgame") {
        session.loadAccount(account, new Uint32Array());
        return {
          result: null,
          document,
          gaps,
          diagnostic: session.diagnostic(pullHistory ?? JSON.stringify(batch)),
        };
      }
      return { result: null, document, gaps };
    }
    planner = batch;
    cleanup = undefined;
    gaps = session.loadAccount(account, Uint32Array.from(requested));
    if (batch?.action === "cleanup" && request.kind === "tune") {
      cleanup = cleanupBatch(session, request, batch.remaining);
      return cleanup();
    }
    const json = JSON.stringify(request);
    comparisonRequest = compare && request.kind === "search" ? request : null;
    session.start(json);
    return step();
  },
  step,
  cancel() {
    session?.cancel();
  },
};

export type SolverApi = typeof api;

expose(api);
