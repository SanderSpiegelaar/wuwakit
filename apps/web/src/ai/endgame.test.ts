import { ok } from "node:assert/strict";
import { expect, test } from "vitest";
import type { AccountDiagnostic } from "../../../../packages/shared-types/src/generated/AccountDiagnostic";
import type { GameDataBundle } from "../../../../packages/shared-types/src/generated/GameDataBundle";
import bundle from "../../../../tests/golden/bundle/valid.json";
import complete from "../../../../tests/golden/diagnostic/complete.json";
import { endgameText } from "./endgame";

const entities = bundle.entities as unknown as GameDataBundle["entities"];
const ref = {
  cycle: "activeEndgame.towerOfAdversity",
  subject: "squadDiagnostics[0]",
  focus: "builds[0]",
};
function example() {
  const data = structuredClone(complete) as AccountDiagnostic;
  const cycle = data.activeEndgame?.towerOfAdversity;
  ok(cycle);
  cycle.cycleEndsAt = Date.now() + 60_000;
  data.activeEndgame = { towerOfAdversity: cycle };
  return data;
}

test("a squad reference explains all moves, exact changes and ER targets together", () => {
  const data = example();
  const squad = data.squadDiagnostics?.[0];
  ok(squad);
  squad.dpsGainPct = 3.12;
  const text = endgameText(ref, data, entities);
  expect(text).toContain("fusion resistance 10%");
  expect(text).toContain(
    "Current DPS 1,000 · Proposed DPS 1,100 · Change +3.12%"
  );
  expect(text).toContain("100% equipped, 110% needed");
  expect(text).toContain("+10% squad DPS");
  expect(text).toContain("Slot 1");
  for (const move of squad.recommendedSwaps) {
    expect(text).toContain(move.instanceId);
  }
  squad.currentDps = null;
  squad.dpsGainPct = null;
  squad.recommendedSwaps = [
    { itemKind: "weapon", instanceId: "test", to: null },
  ];
  expect(endgameText(ref, data, entities)).toContain("Unknown → Bag");
  expect(endgameText(ref, data, entities)).toContain("Change unknown");
});

test("rejects invented, mismatched and expired references", () => {
  const data = example();
  for (const bad of [
    { cycle: "activeEndgame.whimperingWastes" },
    { subject: "builds[0]" },
    { focus: "builds[1]" },
    { focus: "builds[0] +999%" },
  ]) {
    expect(endgameText({ ...ref, ...bad }, data, entities)).toBeUndefined();
  }
  const cycle = data.activeEndgame?.towerOfAdversity;
  ok(cycle);
  cycle.cycleEndsAt = Date.now();
  expect(endgameText(ref, data, entities)).toBeUndefined();
});

test("one build labels unknown values and keeps default DPS separate from the matchup", () => {
  const data = example();
  data.squadDiagnostics = undefined;
  const cycle = data.activeEndgame?.towerOfAdversity;
  const build = data.builds?.[0];
  ok(cycle && build);
  cycle.stageResistances = { demo: {} };
  build.dps = undefined;
  const text = endgameText({ ...ref, subject: "builds[0]" }, data, entities);
  expect(text).toContain("fusion resistance unknown");
  expect(text).toContain("Default scenario DPS · unknown");
  expect(text).not.toContain("→");
  expect(endgameText(ref, data, entities)).toBeUndefined();
});
