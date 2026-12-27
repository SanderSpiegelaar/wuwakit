import { expose, transfer } from "comlink";
import init, { Session, validateWos } from "wuwakit-wasm";

import type { WosDocument } from "../../../../packages/shared-types/src/generated/WosDocument";
import type { Input, Solution, Step } from "./solver-client";

const ready = init({
  module_or_path: new URL(
    "../../../../crates/wuwa-wasm/pkg/wuwakit_wasm_bg.wasm",
    import.meta.url
  ),
});

let session: Session | undefined;

let gaps: Solution["gaps"] = [];

function step(): Step {
  if (!session) {
    throw new Error("Bundle unavailable");
  }
  return session.step(1024)
    ? { result: session.result(), gaps }
    : { progress: session.progress() };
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
  start({ account, requested, request }: Input) {
    if (!session) {
      throw new Error("Bundle unavailable");
    }
    if (request === null) {
      const document: WosDocument = validateWos(account);
      const ids = document.resonators.map((item) => item.resonatorId);
      try {
        gaps = session.loadAccount(account, Uint32Array.from(ids));
      } catch (error) {
        // Rust rejects the snapshot when a requested Resonator is incomplete.
        if (
          !(
            error &&
            typeof error === "object" &&
            "unknownFields" in error &&
            Array.isArray(error.unknownFields)
          )
        ) {
          throw error;
        }
        gaps = error.unknownFields;
      }
      return { result: null, document, gaps };
    }
    gaps = session.loadAccount(account, Uint32Array.from(requested));
    session.start(JSON.stringify(request));
    return step();
  },
  step,
  cancel() {
    session?.cancel();
  },
};

export type SolverApi = typeof api;

expose(api);
