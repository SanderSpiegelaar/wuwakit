import { validate } from "convex-helpers/validators";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import { batch, wellFormed } from "../../../convex/ingest";
import samples from "../samples/cycles.json";
import { batchUpload } from "./batch-upload";
import { whiwa } from "./cycle-stages";
import { dungeonPath, refresh } from "./cycles";
import { poster } from "./publish";

const missingStages = /levels.*0.*stages/u;
const config = {
  confirmedServerReset: { toa: "06:30", whiwa: "06:30" },
  dpmatrix: { "10": { start: "2026-01-01T10:00", finish: "2026-02-01T10:00" } },
};
const pages: Record<string, unknown> = {
  ...samples,
  [dungeonPath]: [{ Id: 40_300, EntityLevel: 80 }],
};
const read = async (path: string) => pages[path];
test("trimmed Encore pages produce one valid batch per mode, even when next Tower is malformed", async () => {
  const bodies: string[] = [];
  vi.stubGlobal("fetch", async (request: Request) => {
    expect(request.url).toBe("https://example.invalid/api/ingest/batch");
    bodies.push(await request.text());
    return new Response("ok");
  });
  try {
    const results = await Effect.runPromise(
      refresh(
        read,
        config,
        batchUpload(poster(new URL("https://example.invalid"), "mock"))
      )
    );
    expect(results[0]?.errors[0]).toContain("toa/44");
    expect(bodies).toHaveLength(3);
    for (const body of bodies) {
      const value = JSON.parse(body);
      expect(validate(batch, value) && wellFormed(value)).toBe(true);
      expect(value.rows[0].buffsJson).not.toContain("<");
    }
    const [tower, wastes, matrix] = bodies.map(
      (body) => JSON.parse(body).rows[0]
    );
    expect(tower.startsAt).toBe(Date.UTC(2026, 11, 7, 6, 30));
    expect(JSON.parse(tower.stagesJson)["Resonant Tower 1"]).toMatchObject({
      enemyLevel: 70,
      enemyBaseDef: 800,
      resistances: { electro: 60 },
      otherEnemies: { "Electro Drake (310000560)": { enemyLevel: 70 } },
    });
    expect(JSON.parse(wastes.stagesJson)["40300"]).toMatchObject({
      enemyLevel: 80,
      otherEnemies: {
        "Dwarf Cassowary (310000360)": { resistances: { glacio: 10 } },
      },
    });
    expect(Object.values(JSON.parse(matrix.stagesJson))[0]).toMatchObject({
      enemyLevel: 90,
      resistances: { havoc: 40 },
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
test("missing field reports its path and leaves the other modes unchanged", async () => {
  const baseline = await Effect.runPromise(refresh(read, config));
  const broken = await Effect.runPromise(
    refresh(
      async (path) =>
        path === "whiwa/25"
          ? { season: 25, levels: [{ desc: "" }] }
          : read(path),
      config
    )
  );
  expect(broken[1]?.errors[0]).toMatch(missingStages);
  expect(broken[1]?.rows).toEqual([]);
  expect([broken[0], broken[2]]).toEqual([baseline[0], baseline[2]]);
});
test("rejects duplicate Wastes dungeon IDs before reading their monsters", async () => {
  const reads: string[] = [];
  const stage = (monster: number, buff: string) => ({
    instId: 40_300,
    dungeonDesc: "",
    buffs: [{ desc: buff }],
    monsters: [{ id: monster, name: `Monster ${monster}` }],
  });
  const page = {
    season: 25,
    levels: [
      { desc: "first", stages: [stage(1, "a")] },
      { desc: "second", stages: [stage(2, "b")] },
    ],
  };
  const properties = {
    LifeMax: { Value: 1000 },
    Def: { Value: 100 },
    DamageResistanceElement1: { Value: 10 },
    DamageResistanceElement2: { Value: 10 },
    DamageResistanceElement3: { Value: 10 },
    DamageResistanceElement4: { Value: 10 },
    DamageResistanceElement5: { Value: 10 },
    DamageResistanceElement6: { Value: 10 },
  };
  const readMonster = (path: string) => {
    reads.push(path);
    return Promise.resolve({
      Id: Number(path.split("/")[1]),
      Properties: properties,
    });
  };
  await expect(
    whiwa(page, 25, new Map([[40_300, 80]]), readMonster)
  ).rejects.toThrow("Duplicate stage 40300");
  expect(reads).toEqual(["monster/1"]);
});

test("no reset or Matrix dates means no uploads, absent dungeon level stays unknown", async () => {
  const upload = vi.fn(() => Effect.void);
  const results = await Effect.runPromise(
    refresh(
      async (path) => (path === dungeonPath ? [] : read(path)),
      { confirmedServerReset: {}, dpmatrix: {} },
      upload
    )
  );
  expect(upload).not.toHaveBeenCalled();
  expect(results[2]?.report[0]?.skipped).toContain("dpmatrix.10");
  expect(results[1]?.report[0]?.stages["40300"]).not.toHaveProperty(
    "enemyLevel"
  );
});
