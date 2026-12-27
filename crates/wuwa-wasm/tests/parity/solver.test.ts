import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  initSync,
  parity_bundle,
  parity_mismatch,
  Session,
  sampled_draws,
} from "../../pkg/wuwakit_wasm.js";
import requests from "./requests.json";

function read(path: string) {
  return readFileSync(new URL(path, import.meta.url));
}

test("release WASM agrees with native solver results and ordered draws", () => {
  initSync({ module: read("../../pkg/wuwakit_wasm_bg.wasm") });
  const session = new Session(parity_bundle());
  try {
    const account = read("account.json").toString();
    expect(
      session.loadAccount(account, Uint32Array.of(1306, 1204, 1503))
    ).toEqual([]);
    const results: Record<string, unknown> = {
      draws: sampled_draws(account, JSON.stringify(requests.sampled)),
    };
    const deadline = performance.now() + 20_000;
    for (const [name, request] of Object.entries(requests)) {
      session.start(JSON.stringify(request));
      while (!session.step(4096)) {
        if (performance.now() > deadline) {
          throw new Error(`Timed out during ${name}`);
        }
      }
      results[name] = session.result();
    }
    expect(
      parity_mismatch(read("expected.json").toString(), JSON.stringify(results))
    ).toBeUndefined();
  } finally {
    session.free();
  }
}, 20_000);
