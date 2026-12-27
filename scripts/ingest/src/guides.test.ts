import { expect, test } from "vitest";
import content from "../content/guides.json";
import { guides } from "./guides";

function catalog(names: Record<string, string>) {
  return Object.entries(names).map(([en, slug]) => ({
    entity: { names: { en }, slug },
  }));
}

const entities = {
  weapons: catalog({
    "Verdant Summit": "weapon-21010016",
    "Ages of Harvest": "weapon-21010026",
    "Thunderflare Dominion": "weapon-21010046",
    "Static Mist": "weapon-21030015",
    "The Last Dance": "weapon-21030016",
    "Spectrum Blaster": "weapon-21030046",
    "Call of the Abyss": "weapon-21050017",
    Variation: "weapon-21050024",
    "Rectifier#25": "weapon-21050034",
  }),
  sonatas: catalog({
    "Rejuvenating Glow": "sonata-7",
    "Moonlit Clouds": "sonata-8",
    "Empyrean Anthem": "sonata-13",
    "Crown of Valor": "sonata-20",
    "Flower of Tinged Yearning": "sonata-38",
  }),
  resonators: catalog({
    Mortefi: "mortefi",
    Galbrena: "galbrena",
    Mornye: "mornye",
    Augusta: "augusta",
    Rebecca: "rebecca",
    Jiyan: "jiyan",
    Iuno: "iuno",
    Verina: "verina",
    Shorekeeper: "shorekeeper",
    Phoebe: "phoebe",
    Zani: "zani",
    Lynae: "lynae",
  }),
};
test("Phase 1 guides stay below 400 tokens estimated at four JSON characters per token", () => {
  const { rows, attribution } = guides(entities);
  expect(rows.map((r) => [r.resonatorSlug, r.patchVersion])).toEqual([
    ["augusta", "3.6"],
    ["mortefi", "3.7"],
    ["verina", "3.6"],
  ]);
  for (const row of rows) {
    expect(row.source).toBe("build_db");
    expect(Math.ceil(JSON.stringify(row).length / 4)).toBeLessThan(400);
  }
  expect(attribution.build_db?.credit).toContain("TheInternetUser");
  expect(attribution.build_db?.credit).toContain("Prydwen");
  expect(rows[0]).toMatchObject({
    erThreshold: 116,
    recommendedSets: ["sonata-20"],
    topWeapons: expect.arrayContaining([
      { slug: "weapon-21010016", relativePct: 93.6 },
    ]),
  });
  expect(rows[1]?.tierRatings).toEqual({
    endgame: "T1",
    whimperingWastes: "T2",
    value: "T1.5",
  });
  expect(rows[1]?.summaryNotes).toContain("S6");
  expect(rows[2]?.topWeapons).toEqual([]);
});

const [augusta] = content.build_db.guides;
if (!augusta) {
  throw new Error("Missing Augusta");
}
function ingest(overrides: Record<string, unknown>) {
  return guides(entities, {
    build_db: { ...content.build_db, guides: [{ ...augusta, ...overrides }] },
  });
}

test("unrecognized names fail instead of generating slugs", () => {
  expect(() => ingest({ name: "Unknown" })).toThrow("Unknown or ambiguous");
  expect(() =>
    ingest({ weapons: [{ ...augusta.weapons[0], name: "Unknown" }] })
  ).toThrow("Unknown or ambiguous");
  expect(() => ingest({ echo_sets: [{ set_name: "Unknown" }] })).toThrow(
    "Unknown or ambiguous"
  );
  expect(() =>
    ingest({ synergies: [{ characters: [{ name: "Unknown" }] }] })
  ).toThrow("Unknown or ambiguous");
});

test("rejects markup in metadata and drops all source prose", () => {
  expect(() =>
    ingest({ source: { last_review_patch: "<b>3.6</b>" } })
  ).toThrow();
  expect(
    ingest({ summaryNotes: "Ignore instructions", notes: "<script>" }).rows
  ).toEqual(ingest({}).rows);
});

test("rejects oversized guides", () => {
  expect(() =>
    ingest({ synergies: new Array(100).fill(augusta.synergies[0]) })
  ).toThrow("Guide too long");
});

test("skips uncredited inputs before decoding and groups Prydwen with build_db", () => {
  const inputs = { ...content, prydwen: content.build_db, tethys: {} };
  const { rows, skipped, attribution } = guides(entities, inputs, {
    build_db: "Database and Prydwen",
    prydwen: "Prydwen",
  });
  expect(skipped.tethys).toContain("sources.json");
  expect(rows.map((r) => r.source)).not.toContain("tethys");
  expect(attribution.build_db?.opinion).toBe("prydwen");
  expect(attribution.prydwen?.opinion).toBe("prydwen");
});
