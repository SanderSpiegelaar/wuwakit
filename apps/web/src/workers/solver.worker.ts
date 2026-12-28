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
let tuning: Extract<SolverRequest, { kind: "tune" }> | undefined;
let nextEcho = 0;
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
  if (keepBest) {
    session.cancel();
  } else if (!session.step(1024)) {
    return {
      progress: planner?.action === "cleanup" ? nextEcho : session.progress(),
    };
  }
  const result = session.result();
  if (planner) {
    if (planner.action === "cleanup" && tuning) {
      const instanceId = planner.remaining[nextEcho];
      if (instanceId) {
        nextEcho += 1;
        session.start(JSON.stringify({ ...tuning, instanceId }));
        return { progress: nextEcho };
      }
    }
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
  start({ account, requested, request, compare, planner: batch }: Input) {
    if (!session) {
      throw new Error("Bundle unavailable");
    }
    if (request === null) {
      const [document, found]: [WosDocument, Solution["gaps"]] =
        session.inspectAccount(account);
      gaps = found;
      return { result: null, document, gaps };
    }
    planner = batch;
    tuning = request.kind === "tune" ? request : undefined;
    nextEcho = 0;
    gaps = session.loadAccount(account, Uint32Array.from(requested));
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
