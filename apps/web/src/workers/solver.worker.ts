import { expose } from "comlink";
import init, { add } from "wuwakit-wasm";

const ready = init({
  module_or_path: new URL(
    "../../../../crates/wuwa-wasm/pkg/wuwakit_wasm_bg.wasm",
    import.meta.url
  ),
});

const api = {
  async add(a: number, b: number) {
    await ready;
    return add(a, b);
  },
};

export type SolverApi = typeof api;

expose(api);
