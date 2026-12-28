import { expect, test } from "vitest";
import type { EchoItem } from "../../../../../../packages/shared-types/src/generated/EchoItem";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import { parity_bundle } from "../../../../e2e/wasm";
import { nextTune, unavailable } from "./next-tune";

const bundle: GameDataBundle = JSON.parse(parity_bundle());
const item: EchoItem = {
  instanceId: "echo",
  echoId: 6_000_164,
  level: 15,
  rarity: 5,
  substats: [],
};
const rate = { key: "crit_rate", value: 6 } as const;
const dmg = { key: "crit_dmg", value: 12 } as const;

test("only missing Crit stats are requested, including for a confirmed empty Echo", () => {
  expect(nextTune(item, bundle)).toMatchObject({
    slot: 1,
    unlock: 5,
    request: { wanted: ["crit_rate", "crit_dmg"] },
  });
  expect(nextTune({ ...item, substats: [rate] }, bundle)).toMatchObject({
    slot: 2,
    unlock: 10,
    request: { wanted: ["crit_dmg"] },
  });
  expect(nextTune({ ...item, substats: [dmg] }, bundle)).toMatchObject({
    request: { wanted: ["crit_rate"] },
  });
  expect(nextTune({ ...item, substats: [rate, dmg] }, bundle)).toMatchObject({
    missing: [],
    request: {
      wanted: bundle.echoTables.substats
        .map((row) => row.key)
        .filter((key) => key !== rate.key && key !== dmg.key),
    },
  });
});

test("incomplete or unsupported Echoes give a reason without requesting odds", () => {
  expect(nextTune({ ...item, level: undefined }, bundle)).toContain("level");
  expect(nextTune({ ...item, substats: undefined }, bundle)).toContain(
    "missing substats"
  );
  expect(nextTune({ ...item, rarity: 4 }, bundle)).toContain("four-star");
  expect(nextTune({ ...item, rarity: 3 }, bundle)).toContain("five-star");
  expect(nextTune({ ...item, rarity: undefined }, bundle)).toContain("rarity");
  expect(nextTune({ ...item, echoId: 0 }, bundle)).toContain(
    "current game data"
  );
  expect(nextTune(item, null)).toBe(unavailable);
  expect(nextTune(item, undefined)).toBeUndefined();
  expect(
    nextTune(
      {
        ...item,
        level: 25,
        substats: bundle.echoTables.substats
          .slice(0, 5)
          .map(({ key }) => ({ key, value: 5 })),
      },
      bundle
    )
  ).toBeNull();
});
