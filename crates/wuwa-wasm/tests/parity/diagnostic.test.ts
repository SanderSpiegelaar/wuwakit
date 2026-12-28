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
    const [teams, schedule] = jobs.map((job) => {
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
      return session.result();
    });
    expect(run(actions.endgame).squadDiagnostics).toEqual(teams.squads);
    expect(run(actions.farming)).toMatchObject({
      waveplateRoiRanking: schedule.ranking,
      budget: schedule.budget,
    });
    const { coverage, pulls, banners } = actions.pulls;
    expect(run(actions.pulls).conveneState).toEqual([
      session.pity(JSON.stringify({ coverage: coverage[0], pulls, banners })),
    ]);
    function mismatch(name: keyof typeof actions) {
      return parity_mismatch(
        read(`diagnostic/${name}.json`).toString(),
        JSON.stringify(run(actions[name]))
      );
    }
    for (const name of ["cleanup", "endgame", "pulls", "farming"] as const) {
      expect(mismatch(name)).toBeUndefined();
    }
    session.loadAccount(JSON.stringify(card), new Uint32Array());
    expect(() => run(actions.endgame)).toThrow();
    expect(() => run(actions.farming)).toThrow();
    expect(mismatch("card")).toBeUndefined();
    expect(() => session.loadAccount("{", new Uint32Array())).toThrow();
    expect(() => run(actions.card)).toThrow();
  } finally {
    session.free();
  }
}, 20_000);

test("failed and abandoned jobs cannot supply earlier planner results", () => {
  initSync({ module: read("../../pkg/wuwakit_wasm_bg.wasm") });
  const session = new Session(parity_bundle());
  const { account, actions, jobs } = fixture;
  try {
    session.loadAccount(
      JSON.stringify(account),
      Uint32Array.of(1503, 1204, 1306)
    );
    for (const [index, action] of [
      actions.endgame,
      actions.farming,
      actions.cleanup,
    ].entries()) {
      const job = jobs[index];
      session.start(JSON.stringify(job));
      const deadline = performance.now() + 20_000;
      while (!session.step(4096)) {
        if (performance.now() > deadline) {
          throw new Error(`Timed out during ${job.kind}`);
        }
      }
      const project = () => session.diagnostic(JSON.stringify(action));
      expect(project()).toBeDefined();
      if (job.kind === "tune") {
        session.start(JSON.stringify(job));
        session.cancel();
      } else {
        expect(() =>
          session.start(
            JSON.stringify({
              ...job,
              squads: [{ ...job.squads?.[0], scenario: "missing" }],
            })
          )
        ).toThrow();
      }
      expect(project).toThrow();
      expect(() => session.result()).toThrow();
    }
  } finally {
    session.free();
  }
}, 20_000);

test("a card reports only its own gaps and keeps known Sonata pieces without stats", () => {
  initSync({ module: read("../../pkg/wuwakit_wasm_bg.wasm") });
  const session = new Session(parity_bundle());
  const { card, actions, account } = fixture;
  try {
    const partial = {
      ...card,
      resonators: [...card.resonators, { resonatorId: 1204 }],
    };
    const project = (echoes: unknown[]) => {
      session.loadAccount(
        JSON.stringify({ ...partial, echoes }),
        new Uint32Array()
      );
      return session.diagnostic(JSON.stringify(actions.card));
    };
    const echo = { ...account.echoes[1], equippedBy: 1306 };
    const known = project([echo]);
    expect(known.coverage.unknownFields.join()).not.toContain("1204");
    expect(known.builds[0].sonatas).toEqual({ 20: 1 });
    const unknown = project([
      { instanceId: echo.instanceId, echoId: echo.echoId, equippedBy: 1306 },
    ]);
    expect(unknown.builds[0].unknownFields).toEqual(
      expect.arrayContaining(["mainEchoId", "sonatas"])
    );
  } finally {
    session.free();
  }
});

test("endgame builds use the selected team scenario and stage", () => {
  initSync({ module: read("../../pkg/wuwakit_wasm_bg.wasm") });
  const bundle = JSON.parse(parity_bundle());
  const solo = bundle.scenarios.find((s: { id: string }) => s.id === "augusta");
  bundle.scenarios.push({
    ...solo,
    id: "alternate",
    durationSeconds: 5,
    resonatorIds: [1306, 1204],
    hits: [
      {
        ...solo.hits[0],
        activeBuffs: [
          {
            effectId: "weapon-21030015-atk_pct",
            providerResonatorId: 1204,
            providerWeaponRank: 1,
            stacks: 1,
          },
        ],
      },
    ],
  });
  const session = new Session(JSON.stringify(bundle));
  try {
    const stage = { ...bundle.combatConstants.enemies[0], enemyBaseDef: 500 };
    session.loadAccount(
      JSON.stringify(fixture.account),
      Uint32Array.of(1503, 1204, 1306)
    );
    session.start(
      JSON.stringify({
        kind: "teamSearch",
        squads: [
          { scenario: "verina", weight: 1, overrides: [] },
          { scenario: "alternate", weight: 2, stage, overrides: [] },
        ],
      })
    );
    expect(session.step(1_000_000)).toBe(true);
    const { builds, squadDiagnostics } = session.diagnostic(
      JSON.stringify(fixture.actions.endgame)
    );
    const build = builds.find(
      (b: { resonatorId: number }) => b.resonatorId === 1306
    );
    expect(build.scenarioId).toBe("alternate");
    expect(builds).toContainEqual(
      expect.objectContaining({
        resonatorId: 1204,
        weaponId: 21_030_084,
        dps: 0,
      })
    );
    expect(build.dps).toBeCloseTo(squadDiagnostics[0].currentDps);
  } finally {
    session.free();
  }
});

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

test("cleanup starts fresh after inventory B and retains A when B repeats", () => {
  initSync({ module: read("../../pkg/wuwakit_wasm_bg.wasm") });
  const session = new Session(parity_bundle());
  try {
    const gear = JSON.parse(read("account.json").toString());
    session.loadAccount(JSON.stringify(gear), Uint32Array.of(1306, 1204, 1503));
    function tune(index: number) {
      const request = {
        kind: "tune",
        instanceId: gear.echoes[index].instanceId,
        costLimit: 12,
        shortlist: 5,
      };
      session.start(JSON.stringify(request));
      while (!session.step(4096)) {
        // Finish the current tune.
      }
    }
    tune(1);
    session.beginCleanup();
    tune(0);
    tune(1);
    const result = session.diagnostic('{"action":"cleanup"}');
    expect(result.topUnrolledEchoCandidates).toHaveLength(2);
  } finally {
    session.free();
  }
}, 30_000);
