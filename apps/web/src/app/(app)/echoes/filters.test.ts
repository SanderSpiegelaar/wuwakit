import { expect, test } from "@effect/vitest";
import type { EchoItem } from "../../../../../../packages/shared-types/src/generated/EchoItem";
import { catalog } from "./display";
import type { Filters } from "./filters";
import { filters, selectEchoes } from "./filters";
import { unavailable } from "./next-tune";

const empty: Filters = {
  q: "",
  sonata: null,
  owner: null,
  level: null,
  main: null,
  sub: null,
  unknown: null,
  tuning: null,
  sort: null,
};
const complete: EchoItem = {
  instanceId: "a",
  echoId: 10,
  sonataId: 2,
  cost: 4,
  rarity: 5,
  level: 0,
  equippedBy: null,
  mainStat: { key: "atk_pct", value: 5 },
  substats: [],
  locked: false,
  discarded: false,
};
const worn: EchoItem = {
  ...complete,
  instanceId: "b",
  echoId: 11,
  level: 15,
  equippedBy: 3,
  equippedSlot: 1,
  substats: [{ key: "crit_rate", value: 6 }],
};
const unknown: EchoItem = { instanceId: "c", echoId: 12 };
const names = catalog([
  { gameId: 11, payloadJson: '{"entity":{"names":{"en":"Crownless"}}}' },
]);
function find(values: Partial<Filters>) {
  return selectEchoes(
    [unknown, complete, worn],
    { ...empty, ...values },
    names
  );
}
test("unknown observations never satisfy a field filter, even zero or unequipped", () => {
  expect(find({ unknown: "yes" })).toEqual([unknown]);
  expect(find({ level: "0" })).toEqual([complete]);
  expect(find({ owner: "none" })).toEqual([complete]);
  expect(find({ owner: "3" })).toEqual([worn]);
  expect(find({ sonata: "2" })).toEqual([complete, worn]);
  expect(find({ main: "atk_pct" })).toEqual([complete, worn]);
  expect(find({ sub: "crit_rate" })).toEqual([worn]);
  expect(find({ unknown: "yes", level: "0" })).toEqual([]);
});
test("name and catalog search combine with all selected filters", () => {
  const all = {
    q: "CROWN",
    level: "15",
    sonata: "2",
    main: "atk_pct",
    sub: "crit_rate",
    owner: "3",
  };
  expect(find(all)).toEqual([worn]);
  expect(find({ ...all, owner: "none" })).toEqual([]);
  expect(find({ q: "#10" })).toEqual([complete]);
  expect(find({ q: "unknown" })).toEqual([]);
  expect(find({ sort: "highest" })).toEqual([worn, complete, unknown]);
  expect(find({ sort: "lowest" })).toEqual([complete, worn, unknown]);
});
test("malformed query values are ignored", () => {
  expect(filters.level.parse("0x10")).toBeNull();
  expect(filters.level.parse("26")).toBeNull();
  expect(filters.owner.parse("-1")).toBeNull();
  expect(filters.sonata.parse("1.2")).toBeNull();
  expect(filters.main.parse("bogus")).toBeNull();
  expect(filters.q.parse("Nightmare: Crownless")).toBe("Nightmare: Crownless");
  expect(filters.q.parse('{"echoId":10}')).toBeNull();
  expect(filters.q.parse("00000000-0000-4000-8000-000000000001")).toBeNull();
});

test("tuning sort keeps exact zero above missing results and pending rows remain filterable", () => {
  const fits = (upgradeProbability: number) => {
    const plan = {
      noBaseline: false as const,
      estimated: false as const,
      upgradeProbability,
      expectedGainPct: 0,
      expectedEchoExp: 0,
      expectedTuners: 10,
      shortlistTruncated: true,
      echoExpEstimated: false,
    };
    return {
      name: "Augusta",
      fit: { resonatorId: 1306, nextTune: plan, fullTuning: plan },
    };
  };
  const results = new Map([
    ["a", fits(0)],
    ["b", fits(0.5)],
  ]);
  const data = [unknown, complete, worn];
  expect(
    selectEchoes(data, { ...empty, sort: "tuning" }, names, results)
  ).toEqual([worn, complete, unknown]);
  expect(
    selectEchoes(data, { ...empty, tuning: "positive" }, names, results)
  ).toEqual([unknown, worn]);
  expect(
    selectEchoes(data, { ...empty, tuning: "zero" }, names, results)
  ).toEqual([unknown, complete]);
});

test("a failed calculation stays listed, so the player can retry it", () => {
  const failed = new Map([
    ["a", unavailable],
    ["b", "Fully tuned"],
  ]);
  for (const tuning of ["positive", "zero"] as const) {
    expect(
      selectEchoes([complete, worn], { ...empty, tuning }, names, failed)
    ).toEqual([complete]);
  }
});
