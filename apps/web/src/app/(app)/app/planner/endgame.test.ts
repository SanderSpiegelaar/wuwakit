import { ok } from "node:assert/strict";
import { expect, test } from "vitest";
import type { GameDataBundle } from "../../../../../../../packages/shared-types/src/generated/GameDataBundle";
import { parity_bundle } from "../../../../../e2e/wasm";
import type { Selection } from "./endgame";
import { endgameInput } from "./endgame";

const bundle: GameDataBundle = JSON.parse(parity_bundle());
const members = [1306, 1204, 1503];
const selection: Selection = {
  id: "test",
  offset: 3_600_000,
  stage: {
    label: "Test stage",
    cycle: {
      mode: "doubled_pawns_matrix",
      cycleId: "test",
      startsAt: 1,
      startsBasis: "utc",
      endsAt: 5_000_000,
      endsBasis: "server",
      buffsJson: "[]",
      stagesJson: "{}",
    },
    enemy: {
      enemyLevel: 90,
      resistances: { electro: 0, fusion: 35, spectro: 5 },
    },
  },
};

test("the planner uses the squad override, saved limit and UTC end time", () => {
  const input = endgameInput(bundle, "account", members, 9, selection);
  ok(typeof input !== "string" && input.request);
  expect(input.request.squads[0]?.stage).toEqual({
    id: "test",
    level: 90,
    resistancesPct: selection.stage.enemy.resistances,
  });
  expect(input.request.squads[0]?.overrides.map((r) => r.costLimit)).toEqual([
    9, 9, 9,
  ]);
  expect(input.activeEndgame.doubledPawnsMatrix?.cycleEndsAt).toBe(1_400_000);
});

test("incomplete enemies or members block squad search but one build needs no search", () => {
  const partial = {
    ...selection,
    stage: {
      ...selection.stage,
      enemy: { enemyLevel: 70, resistances: { electro: 0 } },
    },
  };
  expect(endgameInput(bundle, "account", members, 12, partial)).toContain(
    "elemental resistance"
  );
  expect(endgameInput(bundle, "account", [1306], 12, selection)).toContain(
    "Forte"
  );
  const single = endgameInput(bundle, "account", [1306], 12, {
    ...partial,
    resonatorId: 1306,
  });
  expect(single).toMatchObject({
    request: null,
    requested: [],
    planner: { action: "endgame", resonatorId: 1306 },
  });
});
