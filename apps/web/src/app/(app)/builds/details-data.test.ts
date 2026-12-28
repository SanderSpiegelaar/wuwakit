import { expect, test } from "vitest";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { ImportPlan } from "../../../../../../packages/shared-types/src/generated/ImportPlan";
import { parity_bundle, Session } from "../../../../e2e/wasm";
import { detailsDocument } from "./details-data";

const bundle: GameDataBundle = JSON.parse(parity_bundle());
const weapon = {
  instanceId: "00000000-0000-4000-8000-000000000001",
  weaponId: 21_010_046,
  level: 90,
  equippedBy: 1306,
};
const echo = {
  instanceId: "00000000-0000-4000-8000-000000000002",
  echoId: 6_000_164,
  sonataId: 20,
  rarity: 5,
  cost: 1,
  equippedBy: 1306,
  equippedSlot: 2,
  substats: [],
  locked: true,
};
const resonator = { resonatorId: 1306, level: 90, forte: { normal: 9 } };
const gear = { resonator, weapon, echoes: [echo] };

test("a partial WOS review changes only the edited details, leaving unknown fields absent", () => {
  const { document } = detailsDocument(bundle, gear, {
    resonanceChain: "0",
    "forte.skill": "10",
    "weapon.ascension": "6",
    [`${echo.instanceId}.level`]: "25",
    [`${echo.instanceId}.mainStat`]: "atk_pct",
  });
  const other = {
    ...echo,
    instanceId: "00000000-0000-4000-8000-000000000003",
    equippedSlot: 1,
  };
  const account = {
    ...document,
    resonators: [resonator],
    weapons: [weapon],
    echoes: [echo, other],
  };
  const session = new Session(parity_bundle());
  try {
    session.loadAccount(JSON.stringify(account), []);
    session.start(
      JSON.stringify({
        kind: "import",
        format: "wos",
        json: JSON.stringify(document),
      })
    );
    expect(session.step(1)).toBe(true);
    const plan: ImportPlan = session.result();
    expect(plan.errors).toEqual([]);
    expect(plan.after).toStrictEqual({
      ...account,
      resonators: [
        { ...resonator, resonanceChain: 0, forte: { normal: 9, skill: 10 } },
      ],
      weapons: [{ ...weapon, ascension: 6 }],
      echoes: [
        { ...echo, level: 25, mainStat: { key: "atk_pct", value: 18 } },
        other,
      ],
    });
  } finally {
    session.free();
  }
});

test("unchanged fields and empty groups produce no updates", () => {
  expect(
    detailsDocument(bundle, gear, {
      level: "90",
      ascension: "",
      "forte.normal": "9",
      "minorNodes.0": "",
    }).dirty
  ).toBe(false);
  const partial = detailsDocument(bundle, gear, {
    "inherentSkills.1": "false",
  });
  expect(partial.errors["inherentSkills.0"]).toBeTruthy();
  expect(partial.document.resonators).toEqual([]);
});
