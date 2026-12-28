import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  initSync,
  parity_bundle,
  parity_mismatch,
  Session,
} from "../../pkg/wuwakit_wasm.js";
import fixture from "./diagnostic.json";

function read(path: string) {
  return readFileSync(new URL(path, import.meta.url));
}

test("planner actions match native jobs and forget the previous account", () => {
  initSync({ module: read("../../pkg/wuwakit_wasm_bg.wasm") });
  const session = new Session(parity_bundle());
  try {
    const { actions, account, card, jobs } = fixture;
    const run = (action: unknown) => session.diagnostic(JSON.stringify(action));
    const deadline = performance.now() + 20_000;
    for (const job of jobs) {
      session.loadAccount(
        JSON.stringify(account),
        Uint32Array.of(1503, 1204, 1306)
      );
      session.start(JSON.stringify(job));
      while (!session.step(4096)) {
        if (performance.now() > deadline) {
          throw new Error(`Timed out during ${job.kind}`);
        }
      }
      const result = session.result();
      if (job.kind === "teamSearch") {
        expect(run(actions.endgame).squadDiagnostics).toEqual(result.squads);
      }
      if (job.kind === "schedule") {
        expect(run(actions.farming)).toMatchObject({
          waveplateRoiRanking: result.ranking,
          budget: result.budget,
        });
      }
    }
    const { coverage, pulls, banners } = actions.pulls;
    expect(run(actions.pulls).conveneState).toEqual([
      session.pity(JSON.stringify({ coverage: coverage[0], pulls, banners })),
    ]);
    for (const name of [
      "cleanup",
      "endgame",
      "pulls",
      "farming",
      "card",
    ] as const) {
      if (name === "card") {
        session.loadAccount(JSON.stringify(card), new Uint32Array());
        expect(() => run(actions.endgame)).toThrow();
        expect(() => run(actions.farming)).toThrow();
      }
      expect(
        parity_mismatch(
          read(`diagnostic/${name}.json`).toString(),
          JSON.stringify(run(actions[name]))
        )
      ).toBeUndefined();
    }
    for (const key of ["player_id", "token", "rawLog"]) {
      expect(() => run({ ...actions.card, [key]: "private-marker" })).toThrow();
    }
  } finally {
    session.free();
  }
}, 20_000);

test("action goldens cover every Rust field in the planner contract", () => {
  function paths(value: unknown, found: Set<string>, parent = "$") {
    if (Array.isArray(value)) {
      for (const item of value) {
        paths(item, found, parent);
      }
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        const path = `${parent}.${parent.endsWith(".sonatas") ? "*" : key}`;
        found.add(path);
        paths(child, found, path);
      }
    }
  }
  const complete = JSON.parse(
    read("../../../../tests/golden/diagnostic/complete.json").toString()
  );
  const expected = new Set<string>();
  const actual = new Set<string>();
  for (const [key, value] of Object.entries(complete)) {
    if (
      !["activeEndgame", "confirmedBanners", "relevantMetaGuides"].includes(key)
    ) {
      paths({ [key]: value }, expected);
    }
  }
  expected.delete("$.roster.targetIds");
  for (const name of Object.keys(fixture.actions)) {
    paths(JSON.parse(read(`diagnostic/${name}.json`).toString()), actual);
  }
  expect([...expected].filter((path) => !actual.has(path))).toEqual([]);
});
