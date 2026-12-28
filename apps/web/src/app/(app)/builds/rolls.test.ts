import { expect, test } from "vitest";
import type { EchoRolls } from "../../../../../../packages/shared-types/src/generated/EchoRolls";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import { parity_bundle } from "../../../../e2e/wasm";
import {
  rollGroups,
  rollLabel,
  rollSummary,
  summaryText,
  upperHalf,
} from "./rolls";

const bundle: GameDataBundle = JSON.parse(parity_bundle());
const echoId = "00000000-0000-4000-8000-000000000004";
const echoes: EchoRolls[] = [
  {
    instanceId: echoId,
    echoId: 6_000_164,
    rolls: [
      { key: "crit_rate", value: 8.6, tier: { position: 8, total: 8 } },
      { key: "atk_pct", value: 7, tier: { position: 1, total: 2 } },
      { key: "crit_dmg", value: 9.3, tier: null },
    ],
  },
];

test("known rolls show their place and unknown rolls stay unknown", () => {
  const groups = rollGroups(bundle, echoes, [echoId]);
  expect(
    rollGroups(bundle, echoes, [null, null, null, echoId, null])[0]?.slot
  ).toBe("Echo 4");
  expect(groups).toHaveLength(1);
  expect(groups[0]?.name).toBe("Nightmare: Aero Predator");
  expect(groups[0]?.slot).toBe("Main Echo");
  expect(groups[0]?.rows[0]).toMatchObject({
    name: "CRIT RATE",
    value: "8.6%",
    label: "8 of 8",
    upper: true,
  });
  expect(groups[0]?.rows[1]).toMatchObject({
    name: "ATK",
    value: "7%",
    label: "1 of 2",
    upper: false,
  });
  expect(groups[0]?.rows[2]).toMatchObject({
    name: "CRIT DMG",
    value: "9.3%",
    label: "Unknown",
    tier: null,
    upper: false,
  });
  const summary = rollSummary(groups);
  expect(summary).toEqual({ known: 2, upper: 1, unknown: 1 });
  expect(summaryText(summary)).toBe(
    "1 of 2 known rolls are in the upper half of their possible values."
  );
});

test("roll places and the upper half exclude unknown values", () => {
  expect(rollLabel(null)).toBe("Unknown");
  expect(rollLabel({ position: 5, total: 8 })).toBe("5 of 8");
  expect(upperHalf({ position: 4, total: 8 })).toBe(false);
  expect(upperHalf({ position: 5, total: 8 })).toBe(true);
  expect(upperHalf({ position: 3, total: 4 })).toBe(true);
  expect(summaryText({ known: 0, upper: 0, unknown: 2 })).toBe(
    "No known rolls."
  );
  expect(summaryText({ known: 1, upper: 1, unknown: 0 })).toBe(
    "1 of 1 known roll is in the upper half of their possible values."
  );
});
