import { expect, test } from "vitest";
import {
  chanceText,
  missingChance,
  nextVisible,
  probability,
} from "./build-chance";

test("scroll replaces the visible queue, while the open Echo stays first", () => {
  const rows = Array.from({ length: 3000 }, (_, i) => String(i));
  const answers = new Map([["0", "Fully tuned"]]);
  expect(nextVisible(rows.slice(0, 5), answers)).toBe("1");
  expect(nextVisible(rows.slice(100, 105), answers)).toBe("100");
  expect(nextVisible(rows.slice(100, 105), answers, "3")).toBe("3");
  expect(nextVisible(["0"], answers)).toBeUndefined();
});
test("missing details and missing baselines never become zero chances", () => {
  const echo = { instanceId: "1", echoId: 1, rarity: 5 };
  expect(missingChance(echo, undefined)).toContain("level");
  expect(missingChance({ ...echo, level: 5 }, undefined)).toContain(
    "missing substats"
  );
  expect(
    missingChance({ ...echo, level: 5, substats: [] }, new Set())
  ).toContain("current game data");
  const plan = {
    noBaseline: true as const,
    estimated: false as const,
    expectedTuners: 10,
    expectedEchoExp: 0,
    echoExpEstimated: true,
    shortlistTruncated: true,
  };
  expect(
    probability({
      name: "Mortefi",
      fit: { resonatorId: 1204, nextTune: plan, fullTuning: plan },
    })
  ).toBeUndefined();
});

test("rounding never shows a small chance as 0% or a high one as 100%", () => {
  expect([0, 0.0001, 0.0005, 0.9994, 0.9999, 1].map(chanceText)).toEqual([
    "0%",
    "<0.1%",
    "0.1%",
    "99.9%",
    ">99.9%",
    "100%",
  ]);
});
