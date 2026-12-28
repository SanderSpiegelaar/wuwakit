import { readFileSync } from "node:fs";
import { initSync } from "../../../crates/wuwa-wasm/pkg/wuwakit_wasm.js";

initSync({
  module: readFileSync(
    new URL(
      "../../../crates/wuwa-wasm/pkg/wuwakit_wasm_bg.wasm",
      import.meta.url
    )
  ),
});

export {
  parity_bundle,
  Session,
} from "../../../crates/wuwa-wasm/pkg/wuwakit_wasm.js";
