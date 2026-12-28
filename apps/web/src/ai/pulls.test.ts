import { expect, test } from "vitest";
import type { Convene } from "../../../../packages/shared-types/src/generated/Convene";
import { currentBanner, schedule } from "./pulls";

test("server banners require a known region and close exactly at their end", () => {
  const convene: Convene = {
    servers: [{ serverId: "asia", region: "Asia", utcOffsetMinutes: 480 }],
    pools: [
      {
        cardPoolType: 1,
        itemKind: "resonator",
        name: "Event",
        guarantee: "fifty_fifty_then_featured",
      },
      {
        cardPoolType: 2,
        itemKind: "weapon",
        name: "Weapon",
        guarantee: "always_featured",
      },
    ],
    standardFiveStars: [],
  };
  const opens = Date.UTC(2026, 1, 1, 2);
  const banner = {
    cardPoolType: 1,
    featuredIds: [1306],
    startsAt: Date.UTC(2026, 1, 1, 10),
    startsBasis: "server",
    endsAt: opens + 1000,
    endsBasis: "utc",
  };
  function rows(serverRegion: string) {
    return schedule(
      JSON.stringify({
        pulls: [{ serverRegion }],
        banners: [banner, { ...banner, cardPoolType: 2 }],
      }),
      convene
    );
  }
  expect(rows("unknown")).toEqual([]);
  const result = rows("Asia");
  expect(result).toHaveLength(1);
  const [row] = result;
  if (!row) {
    throw new Error("Missing banner");
  }
  expect(currentBanner(row, opens - 1)).toBe(false);
  expect(currentBanner(row, opens)).toBe(true);
  expect(currentBanner(row, opens + 1000)).toBe(false);
});
