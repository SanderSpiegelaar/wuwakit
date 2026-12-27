import { expose, transfer } from "comlink";
import init, { add, Session } from "wuwakit-wasm";

const ready = init({
  module_or_path: new URL(
    "../../../../crates/wuwa-wasm/pkg/wuwakit_wasm_bg.wasm",
    import.meta.url
  ),
});

let session: Session | undefined;

const api = {
  async loadBundle(bytes: ArrayBuffer) {
    await ready;
    const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const next = new Session(json);
    session?.free();
    session = next;
    return transfer(bytes, [bytes]);
  },
  async add(a: number, b: number) {
    await ready;
    return add(a, b);
  },
};

export type SolverApi = typeof api;

expose(api);
