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

test("cancel retains the best conflict-free team assignment so far", () => {
  initSync({ module: read("../../pkg/wuwakit_wasm_bg.wasm") });
  const session = new Session(parity_bundle());
  try {
    session.loadAccount(
      read("account.json").toString(),
      Uint32Array.of(1306, 1204)
    );
    session.start(JSON.stringify(requests.teams));
    expect(session.step(30)).toBe(false);
    expect(session.progress()).toBeGreaterThan(0);
    session.cancel();
    const endgame = () =>
      session.diagnostic(JSON.stringify({ action: "endgame" }));
    expect(endgame).toThrow();
    const best = session.result();
    expect(endgame().squadDiagnostics).toEqual(best.squads);
    expect(best.outcome).toBe("found");
    expect(best.squads).toHaveLength(2);
    for (const squad of best.squads) {
      expect(squad.searchLimits.exhaustive).toBe(false);
      expect(squad.optimalConflictFreeDps).toBeGreaterThan(0);
    }
    expect(best.loadouts).toEqual(
      JSON.parse(read("expected.json").toString()).teams.loadouts
    );
  } finally {
    session.free();
  }
});
