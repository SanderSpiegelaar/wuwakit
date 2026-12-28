import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { initSync, Session, validateWos } from "../pkg/wuwakit_wasm.js";

const read = (file) => readFileSync(new URL(file, import.meta.url));
initSync({ module: read("../pkg/wuwakit_wasm_bg.wasm") });

const resonatorId = 1306;
const instanceId = "00000000-0000-4000-8000-000000000001";
const weaponInstanceId = "00000000-0000-4000-8000-000000000002";
const account = {
  schemaVersion: 1,
  patch: "test",
  resonators: [
    {
      resonatorId,
      level: 90,
      ascension: 6,
      resonanceChain: 0,
      forte: { normal: 1, skill: 1, circuit: 1, liberation: 1, intro: 1 },
      inherentSkills: [false, false],
      minorNodes: new Array(8).fill(false),
    },
  ],
  weapons: [
    {
      instanceId: weaponInstanceId,
      weaponId: 21_010_046,
      rank: 1,
      level: 90,
      ascension: 6,
    },
  ],
  echoes: [
    {
      instanceId,
      echoId: 6_000_164,
      sonataId: 20,
      cost: 1,
      rarity: 5,
      level: 25,
      mainStat: { key: "atk_pct", value: 18 },
      equippedBy: null,
      substats: ["crit_rate", "crit_dmg", "energy_regen", "atk_pct"].map(
        (key) => ({ key, value: 7 })
      ),
    },
  ],
};

const baseSearch = {
  kind: "search",
  resonatorId,
  scenario: null,
  stage: null,
  costLimit: 12,
  energyRegenFloorPct: null,
  critRateFloorPct: null,
  include: [],
  exclude: [],
  shortlist: null,
};

const tune = { kind: "tune", instanceId, costLimit: 12, shortlist: null };

function fixture() {
  const b = JSON.parse(read("../../../tests/golden/bundle/valid.json"));
  const [entities, mainStats] = JSON.parse(
    read("../../wuwa-formulas/tests/kits/patch.json")
  );
  b.entities = entities;
  entities.echoes = entities.echoes.filter(
    (e) => e.id === account.echoes[0].echoId
  );
  b.echoTables.mainStats = mainStats;
  b.echoTables.substats = [
    "atk_flat",
    "def_flat",
    "crit_rate",
    "crit_dmg",
    "hp_flat",
    "def_pct",
    "energy_regen",
    "hp_pct",
    "atk_pct",
    "skill_dmg",
    "basic_dmg",
    "heavy_dmg",
    "liberation_dmg",
  ].map((key) => ({ ...b.echoTables.substats[0], key }));
  b.upgradeCosts = { steps: [], expItems: [], synthesis: [] };
  b.yields = [];
  b.convene.standardFiveStars = [];
  const hitId = Number.MAX_SAFE_INTEGER;
  const { hits } = entities.resonators[0];
  hits.push({ ...hits[0], id: hitId });
  b.scenarios = [
    {
      id: "solo",
      resonatorIds: [resonatorId],
      enemyId: "dummy",
      durationSeconds: 2.5,
      hits: [
        {
          resonatorId,
          hit: { kind: "resonator", hitId },
          count: 1,
          activeBuffs: [],
        },
      ],
    },
  ];
  b.resonatorDefaults = [
    {
      resonatorId,
      scenarioId: "solo",
      energyRegenFloorPct: 0,
      critRateFloorPct: 0,
      score: { kind: "own_dps" },
    },
  ];
  return b;
}

test("WOS preserves absent and null owners and returns distinct validation codes", () => {
  const doc = validateWos(JSON.stringify(account));
  assert.equal(Object.hasOwn(doc.weapons[0], "equippedBy"), false);
  assert.equal(doc.echoes[0].equippedBy, null);
  assert.throws(() => validateWos("{"), { code: "INVALID_JSON" });
  assert.throws(
    () => validateWos(JSON.stringify({ ...account, schemaVersion: 2 })),
    { code: "UNSUPPORTED_SCHEMA_VERSION" }
  );
  assert.throws(
    () => validateWos(JSON.stringify({ ...account, patch: undefined })),
    { code: "MISSING_FIELD", path: "patch" }
  );
  assert.throws(
    () => validateWos(JSON.stringify({ ...account, extra: true })),
    { code: "UNKNOWN_FIELD" }
  );
});

test("account preview returns the document and every snapshot gap", () => {
  const session = new Session(JSON.stringify(fixture()));
  try {
    const complete = JSON.stringify(account);
    assert.deepEqual(session.inspectAccount(complete), [
      validateWos(complete),
      [],
    ]);
    const partial = JSON.stringify({
      ...account,
      resonators: [{ resonatorId }],
    });
    const [document, gaps] = session.inspectAccount(partial);
    assert.deepEqual(document, validateWos(partial));
    assert.throws(
      () => session.loadAccount(partial, [resonatorId]),
      (e) => {
        assert.deepEqual(gaps, e.unknownFields);
        return gaps.length > 1;
      }
    );
    assert.throws(() => session.inspectAccount("{"), { code: "INVALID_JSON" });
  } finally {
    session.free();
  }
});

test("cancel and reuse one snapshot for search, evaluation and advice", () => {
  const b = fixture();
  const session = new Session(JSON.stringify(b));
  try {
    assert.deepEqual(
      session.loadAccount(JSON.stringify(account), Uint32Array.of(resonatorId)),
      []
    );
    const search = JSON.stringify({
      ...baseSearch,
      include: [instanceId],
    });
    session.start(search);
    assert.equal(session.step(1), false);
    assert.equal(session.progress(), 1);
    session.cancel();
    assert.throws(() => session.result(), { code: "MISSING_FIELD" });
    session.start(search);
    assert.equal(session.step(16), true);
    const { loadout, current } = session.result();
    assert.equal(current, null);
    assert.deepEqual(loadout.echoInstanceIds, [
      instanceId,
      null,
      null,
      null,
      null,
    ]);
    const comparison = session.comparison(search, JSON.stringify(loadout));
    assert.equal(comparison.current, null);
    assert.equal(comparison.rolls.length, 1);
    assert.equal(comparison.rolls[0].instanceId, instanceId);
    assert.equal(comparison.rolls[0].rolls.length, 4);
    assert.deepEqual(comparison.rolls[0].rolls[0].tier, {
      position: 1,
      total: 2,
    });
    session.start(
      JSON.stringify({
        kind: "evaluate",
        scenario: "solo",
        loadout,
        teammates: [],
        stage: b.combatConstants.enemies[0],
      })
    );
    assert.equal(session.step(1), true);
    const evaluation = session.result();
    assert.equal(evaluation.hits[0].hitId, Number.MAX_SAFE_INTEGER);
    assert.equal(evaluation.stageBuffsNotCalculated, true);
    assert.ok(evaluation.score > 0);
    session.start(JSON.stringify(tune));
    assert.equal(session.step(1), false);
    assert.equal(session.step(500), true);
    const advice = session.result();
    assert.equal(advice.outcome, "advice");
    assert.equal(advice.verdict, null);
    assert.equal(advice.fits[0].resonatorId, resonatorId);
  } finally {
    session.free();
  }
});

test("failed requests report typed errors and leave the session usable", () => {
  const bundle = fixture();
  assert.throws(
    () =>
      new Session(
        JSON.stringify({ ...bundle, requiredWosSchemaVersion: 2, newData: [] })
      ),
    { code: "UNSUPPORTED_SCHEMA_VERSION" }
  );
  const session = new Session(JSON.stringify(bundle));
  try {
    assert.throws(
      () =>
        session.loadAccount(
          JSON.stringify({ ...account, resonators: [{ resonatorId }] }),
          [resonatorId]
        ),
      (e) => e.code === "MISSING_FIELD" && e.unknownFields.length > 1
    );
    session.loadAccount(JSON.stringify(account), [resonatorId]);
    assert.throws(() => session.start("{"), { code: "INVALID_JSON" });
    assert.throws(() => session.start('{"kind":"typo"}'), {
      code: "INVALID_FIELD",
      path: "$",
    });
    assert.throws(() => session.start('{"kind":"tune"}'), {
      code: "MISSING_FIELD",
    });
    assert.throws(
      () => session.start(JSON.stringify({ ...tune, extra: true })),
      { code: "UNKNOWN_FIELD" }
    );
    const loadout = {
      resonatorId,
      weaponInstanceId,
      echoInstanceIds: [instanceId, null, null, null, null],
    };
    const evaluate = {
      kind: "evaluate",
      scenario: "solo",
      stage: null,
      loadout,
      teammates: [],
    };
    const [enemy] = bundle.combatConstants.enemies;
    for (const [change, code] of [
      [
        {
          loadout: {
            ...loadout,
            echoInstanceIds: [instanceId, instanceId, null, null, null],
          },
        },
        "INVALID_SLOT",
      ],
      [{ teammates: [loadout] }, "INVALID_SLOT"],
      [{ stage: { ...enemy, enemyBaseDef: -1 } }, "INVALID_FIELD"],
      [{ stage: { ...enemy, level: 0 } }, "INVALID_FIELD"],
    ]) {
      assert.throws(
        () => session.start(JSON.stringify({ ...evaluate, ...change })),
        { code }
      );
    }
    assert.throws(
      () =>
        session.start(
          JSON.stringify({
            ...baseSearch,
            include: ["00000000-0000-4000-8000-0000000000ff"],
          })
        ),
      { code: "MISSING_FIELD" }
    );
    session.start(JSON.stringify(tune));
    assert.throws(() => session.step(-1), { code: "INVALID_FIELD" });
    assert.equal(session.step(1), false);
    assert.equal(session.progress(), 0);
    session.cancel();
  } finally {
    session.free();
  }
});

test("pity uses the session bundle and preserves unknown guarantees", () => {
  const session = new Session(JSON.stringify(fixture()));
  try {
    const cardPoolType = 1;
    const history = {
      coverage: {
        cardPoolType,
        lastImportAt: 2000,
        lastImportOutcome: "complete",
      },
      pulls: [
        {
          cardPoolType,
          pullHash: "a".repeat(64),
          resourceId: resonatorId,
          name: "Test",
          qualityLevel: 5,
          rawServerTime: "1970-01-01 01:00:01",
          timeOrdinal: 0,
          serverRegion: "test",
          pulledAt: 1000,
        },
      ],
      banners: [],
    };
    assert.deepEqual(session.pity(JSON.stringify(history)), {
      cardPoolType,
      pity: 0,
      pityExact: true,
      guaranteed: null,
    });
    history.banners.push({
      cardPoolType,
      featuredIds: [resonatorId],
      startsAt: 1000,
      startsBasis: "utc",
      endsAt: 4000000,
      endsBasis: "server",
    });
    assert.equal(session.pity(JSON.stringify(history)).guaranteed, false);
  } finally {
    session.free();
  }
});

test("evaluation accepts a team and rejects impossible builds", () => {
  const bundle = fixture();
  const mate = 1204;
  bundle.scenarios[0].resonatorIds.push(mate);
  const [echo] = account.echoes;
  const [entity] = bundle.entities.echoes;
  bundle.entities.echoes.push({
    ...entity,
    id: 1,
    cost: 4,
    entity: { ...entity.entity, slug: "echo-1", effects: [] },
  });
  const id = (n) => `00000000-0000-4000-8000-0000000000${n}`;
  const session = new Session(JSON.stringify(bundle));
  try {
    session.loadAccount(
      JSON.stringify({
        ...account,
        resonators: [
          ...account.resonators,
          { ...account.resonators[0], resonatorId: mate },
        ],
        weapons: [
          ...account.weapons,
          { ...account.weapons[0], instanceId: id(20), weaponId: 21_030_015 },
        ],
        echoes: [
          echo,
          ...[10, 11, 12, 13].map((n) => ({
            ...echo,
            instanceId: id(n),
            echoId: 1,
            cost: 4,
            mainStat: { key: "crit_rate", value: 22 },
          })),
        ],
      }),
      [resonatorId, mate]
    );
    const run = (change) => {
      session.start(
        JSON.stringify({
          kind: "evaluate",
          scenario: "solo",
          stage: null,
          loadout: {
            resonatorId,
            weaponInstanceId,
            echoInstanceIds: [id(10), id(11), id(12), null, null],
          },
          teammates: [],
          ...change,
        })
      );
      assert.equal(session.step(1), true);
      return session.result();
    };
    const teammate = {
      resonatorId: mate,
      weaponInstanceId: id(20),
      echoInstanceIds: [instanceId, null, null, null, null],
    };
    assert.deepEqual(run({}).missingBuilds, [mate]);
    assert.deepEqual(run({ teammates: [teammate] }).missingBuilds, []);
    assert.throws(
      () =>
        run({
          teammates: [
            { ...teammate, echoInstanceIds: [id(10), null, null, null, null] },
          ],
        }),
      { code: "INVALID_SLOT" }
    );
    assert.throws(
      () =>
        run({
          loadout: {
            resonatorId,
            weaponInstanceId,
            echoInstanceIds: [id(10), id(11), id(12), id(13), null],
          },
        }),
      { code: "INVALID_FIELD", path: "echoInstanceIds" }
    );
    const search = { ...baseSearch, resonatorId: mate };
    session.start(JSON.stringify(search));
    assert.equal(session.step(1), true);
    assert.deepEqual(session.result(), { outcome: "unsupportedResonator" });
    for (const include of [[weaponInstanceId, id(20)], [id(10)]]) {
      assert.throws(
        () =>
          session.start(
            JSON.stringify({
              ...search,
              resonatorId,
              include,
              exclude: [id(10)],
            })
          ),
        { code: "INVALID_FIELD", path: "include" }
      );
    }
  } finally {
    session.free();
  }
});

function convert(session, request) {
  session.start(JSON.stringify(request));
  assert.equal(session.step(1), true);
  return session.result();
}

test("WOS preserves a whole equipped build through review and apply", () => {
  const session = new Session(JSON.stringify(fixture()));
  try {
    const build = structuredClone(account);
    build.weapons[0].equippedBy = resonatorId;
    build.echoes[0].equippedBy = resonatorId;
    build.echoes[0].equippedSlot = 1;
    session.loadAccount(JSON.stringify(build), Uint32Array.of(resonatorId));
    const { json, unsupportedFields } = convert(session, {
      kind: "export",
      format: { kind: "wos" },
    });
    assert.deepEqual(unsupportedFields, []);
    const empty = { ...build, echoes: [], weapons: [], resonators: [] };
    session.loadAccount(JSON.stringify(empty), new Uint32Array());
    const plan = convert(session, { kind: "import", format: "wos", json });
    assert.deepEqual(plan.errors, []);
    const reviewed = convert(session, {
      kind: "reviewImport",
      plan,
      answers: [],
    });
    assert.deepEqual(
      convert(session, { kind: "applyImport", plan: reviewed, answers: [] }),
      build
    );
  } finally {
    session.free();
  }
});

for (const format of [
  { kind: "wutheringTools" },
  {
    kind: "tacetLab",
    exportedAt: "2026-01-01T00:00:00Z",
    timestampMs: 1767225600000,
  },
]) {
  test(`${format.kind} returns conversion losses and ambiguous matches`, () => {
    const session = new Session(JSON.stringify({ ...fixture(), patch: "4.0" }));
    try {
      const current = {
        ...account,
        patch: "4.0",
        weapons: [{ ...account.weapons[0], equippedBy: resonatorId }],
      };
      session.loadAccount(JSON.stringify(current), Uint32Array.of(resonatorId));
      const exported = convert(session, { kind: "export", format });
      assert.ok(exported.unsupportedFields.includes("schemaVersion"));
      const input = { ...JSON.parse(exported.json), extraA: 1, extraB: 2 };
      const plan = convert(session, {
        kind: "import",
        format: format.kind,
        json: JSON.stringify(input),
      });
      assert.deepEqual(plan.errors, []);
      assert.deepEqual(plan.unsupportedFields, plan.source.unsupportedFields);
      for (const field of ["extraA", "extraB"]) {
        assert.ok(plan.unsupportedFields.some((path) => path.endsWith(field)));
      }
      const unclear = plan.matches.filter((match) => match.kind === "unclear");
      assert.ok(unclear.length > 0);
      assert.ok(
        unclear.some((match) => match.candidates.includes(weaponInstanceId))
      );
      assert.throws(
        () => convert(session, { kind: "applyImport", plan, answers: [] }),
        (errors) => errors[0].path === "answers"
      );
      const answers = unclear.map(({ row }) => ({
        kind: "defer",
        row: row.id,
      }));
      const reviewed = convert(session, {
        kind: "reviewImport",
        plan,
        answers,
      });
      assert.deepEqual(
        reviewed.skipped,
        unclear.map(({ row }) => row)
      );
      const saved = convert(session, {
        kind: "applyImport",
        plan: reviewed,
        answers,
      });
      assert.deepEqual(saved.weapons, current.weapons);
    } finally {
      session.free();
    }
  });
}

test("tuning odds use the patch bundle before loading an account", () => {
  const bundle = JSON.parse(read("../../../tests/golden/bundle/valid.json"));
  bundle.echoTables.substats = fixture().echoTables.substats;
  const { rows } = JSON.parse(
    read("../../../scripts/ingest/samples/echoes/patch-4.0.json")
  );
  bundle.echoTables.costs[0].expPerLevel = rows["phantom/phantomlevel"]
    .filter((row) => row.GroupId === 4 && row.Level > 0)
    .map((row) => row.Exp);
  bundle.upgradeCosts.expItems = [
    { itemId: 7, kind: "echo", expPerItem: 5000, shellCreditsPerItem: 500 },
  ];
  const session = new Session(JSON.stringify(bundle));
  try {
    const input = {
      level: 15,
      current: ["atk_pct", "energy_regen", "basic_dmg"],
      wanted: ["crit_rate", "crit_dmg"],
    };
    assert.deepEqual(session.tuningOdds(JSON.stringify(input)), {
      nextTune: {
        atLeastOne: 0.2,
        all: 0,
        tuners: 10,
        estimatedExp: 39_500,
        estimatedShellCredits: 5950,
      },
      allRemaining: {
        atLeastOne: 17 / 45,
        all: 1 / 45,
        tuners: 20,
        estimatedExp: 103_000,
        estimatedShellCredits: 14_300,
      },
    });
    assert.throws(
      () => session.tuningOdds(JSON.stringify({ ...input, wanted: [] })),
      { path: "wanted", message: "Choose at least one substat you want." }
    );
  } finally {
    session.free();
  }
});

test("bag tuning matches a fresh session across exclusions and reloads", () => {
  const b = fixture();
  const [base] = b.entities.echoes;
  const echoes = Array.from({ length: 48 }, (_, i) => {
    const echoId = base.id + i;
    if (i > 0) {
      b.entities.echoes.push({
        ...base,
        id: echoId,
        entity: { ...base.entity, slug: `echo-${echoId}`, effects: [] },
        hitsByRarity: {},
        phantoms: [],
      });
    }
    const substats = account.echoes[0].substats.map((roll, bit) => ({
      ...roll,
      value: i & (1 << bit) ? 8.6 : 7,
    }));
    return {
      ...account.echoes[0],
      echoId,
      substats,
      instanceId: `00000000-0000-4000-8000-${String(i + 10).padStart(12, "0")}`,
      ...(i === 0 ? { equippedBy: resonatorId, equippedSlot: 1 } : {}),
    };
  });
  const bundle = JSON.stringify(b);
  const session = new Session(bundle);
  let reused = false;
  function run(current, doc, echo, costLimit) {
    assert.deepEqual(
      current.loadAccount(doc, new Uint32Array([resonatorId])),
      []
    );
    current.start(
      JSON.stringify({
        ...tune,
        instanceId: echo.instanceId,
        costLimit,
        shortlist: 5,
      })
    );
    let steps = 1;
    while (!current.step(1024)) {
      steps += 1;
    }
    return { steps, result: current.result() };
  }
  try {
    for (const [index, limit] of [12, 4, 12, 12, 12].entries()) {
      if (index === 3) {
        echoes[15].substats = echoes[0].substats;
      }
      if (index === 4) {
        echoes.reverse();
      }
      const doc = JSON.stringify({ ...account, echoes });
      for (const echo of echoes.filter((e, i) => i % 4 === 0 || e.equippedBy)) {
        const fresh = new Session(bundle);
        try {
          const expected = run(fresh, doc, echo, limit);
          const actual = run(session, doc, echo, limit);
          assert.deepEqual(actual.result, expected.result);
          reused ||= actual.steps < expected.steps;
        } finally {
          fresh.free();
        }
      }
    }
    assert.ok(reused);
  } finally {
    session.free();
  }
});
