import { expose, transfer } from "comlink";
import init, { Session } from "wuwakit-wasm";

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
