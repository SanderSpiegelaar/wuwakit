import { expect, test } from "vitest";
import { convene } from "./convene";

// Type numbers in gacha/gachaviewtypeinfo. Only Beginner's Choice has the same number in the history API.
const viewTypes = {
  "Novice Convene": 1,
  "Featured Resonator Convene": 2,
  "Featured Weapon Convene": 3,
  "Standard Resonator Convene": 4,
  "Standard Weapon Convene": 5,
  "New Voyage Resonator Convene": 9,
  "New Voyage Weapon Convene": 10,
  "Collab Resonator Convene": 11,
  "Collab Weapon Convene": 12,
  "Reverb Resonator Convene": 13,
  "Reverb Weapon Convene": 14,
};

test("pools use history API numbers, not view type numbers", () => {
  expect(convene.pools.map((p) => p.cardPoolType)).toEqual([
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
  ]);
  for (const [name, viewType] of Object.entries(viewTypes)) {
    const pool = convene.pools.find((p) => p.name === name);
    expect(pool, name).toBeDefined();
    expect(pool?.cardPoolType, name).not.toBe(viewType);
  }
});

test("a pool without pity limits has an unknown guarantee", () => {
  for (const pool of convene.pools) {
    expect(pool.fiveStarPityPulls === undefined, pool.name).toBe(
      pool.guarantee === "unknown"
    );
  }
});

test("standard 5-stars have a valid start date", () => {
  for (const row of convene.standardFiveStars) {
    expect(Number.isInteger(row.sinceUtcMs)).toBe(true);
  }
});
