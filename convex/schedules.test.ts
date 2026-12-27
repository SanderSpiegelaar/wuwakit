import { afterEach, expect, test, vi } from "vitest";
import banners from "../tests/golden/diagnostic/banners.json";
import cycles from "../tests/golden/diagnostic/endgame-cycles.json";
import guides from "../tests/golden/diagnostic/meta-guides.json";
import { api } from "./_generated/api";
import { setup } from "./test.setup";

afterEach(() => {
  vi.unstubAllEnvs();
});

function fixture() {
  vi.stubEnv("INGEST_API_SECRET", "test-ingest");
  const t = setup();
  async function post(table: string, rows: unknown[]) {
    const response = await t.fetch("/api/ingest/batch", {
      method: "POST",
      headers: { Authorization: "Bearer test-ingest" },
      body: JSON.stringify({ table, rows }),
    });
    return response.status;
  }
  return { t, post };
}

test("refresh replaces only the matching guide and preserves source attribution", async () => {
  const { t, post } = fixture();
  expect(await post("metaGuides", guides)).toBe(200);
  const [first, ...others] = guides;
  const { summaryNotes, ...guide } = first;
  const refreshed = { ...guide, patchVersion: "next" };
  expect(await post("metaGuides", [refreshed])).toBe(200);
  expect(
    await t.query(api.gameData.guidesByResonator, {
      resonatorSlug: first.resonatorSlug,
    })
  ).toEqual([refreshed, ...others]);
});

test("replayed cycles include the UTC start and exclude the server end", async () => {
  const { t, post } = fixture();
  expect(await post("endgameCycles", cycles)).toBe(200);
  expect(await post("endgameCycles", cycles)).toBe(200);
  const [cycle] = cycles;
  const active = async (utc: number, server: number) =>
    (
      await t.query(api.gameData.activeCycles, {
        mode: "tower_of_adversity",
        now: { utc, server },
        cursor: null,
      })
    ).page;
  expect(await active(cycle.startsAt - 1, cycle.startsAt)).toEqual([]);
  expect(await active(cycle.startsAt, cycle.startsAt - 1)).toEqual([cycle]);
  expect(await active(cycle.endsAt, cycle.endsAt - 1)).toEqual([cycle]);
  expect(await active(cycle.endsAt - 1, cycle.endsAt)).toEqual([]);
});

test("replayed banners retain history without filling schedule gaps", async () => {
  const { t, post } = fixture();
  expect(await post("banners", banners)).toBe(200);
  expect(await post("banners", banners)).toBe(200);
  const [banner] = banners;
  const history = async (utc: number, server: number) =>
    (
      await t.query(api.gameData.bannersByPool, {
        cardPoolType: banner.cardPoolType,
        now: { utc, server },
        cursor: null,
      })
    ).page;
  expect(await history(banner.startsAt - 1, banner.startsAt)).toEqual([
    { banner, current: false },
  ]);
  expect(await history(banner.startsAt, banner.startsAt)).toEqual([
    { banner, current: true },
  ]);
  expect(await history(banner.endsAt - 1, banner.endsAt)).toEqual([
    { banner, current: false },
  ]);
});

test("invalid sources, intervals, JSON or bases reject the whole batch", async () => {
  const { t, post } = fixture();
  expect(
    await post("metaGuides", [guides[0], { ...guides[1], source: "other" }])
  ).toBe(400);
  for (const invalid of [
    { mode: "other" },
    { endsAt: cycles[0].startsAt - 1 },
    { stagesJson: "{" },
    { stagesJson: '{"demo":{"enemyLevel":"70"}}' },
    { stagesJson: '{"demo":{"resistances":{"ice":10}}}' },
    { stagesJson: '{"demo":{"otherEnemies":{"add":{"enemyLevel":1.5}}}}' },
    { stagesJson: "[]" },
    { buffsJson: "null" },
  ]) {
    expect(
      // biome-ignore lint/performance/noAwaitInLoops: check each rejected batch in isolation.
      await post("endgameCycles", [cycles[0], { ...cycles[1], ...invalid }])
    ).toBe(400);
  }
  for (const invalid of [
    { sourceUrl: "http://example.invalid" },
    { startsBasis: "local" },
    { endsBasis: "local" },
    { endsAt: 0 },
  ]) {
    expect(
      // biome-ignore lint/performance/noAwaitInLoops: check each rejected batch in isolation.
      await post("banners", [banners[0], { ...banners[0], ...invalid }])
    ).toBe(400);
  }
  await t.run(async (ctx) => {
    expect(await ctx.db.query("metaGuides").first()).toBeNull();
    expect(await ctx.db.query("endgameCycles").first()).toBeNull();
    expect(await ctx.db.query("banners").first()).toBeNull();
  });
});

test("pool history continues past the first bounded page", async () => {
  const { t, post } = fixture();
  const [banner] = banners;
  const rows = Array.from({ length: 51 }, (_, i) => ({
    ...banner,
    startsAt: banner.startsAt + i,
  }));
  expect(await post("banners", rows)).toBe(200);
  const args = {
    cardPoolType: banner.cardPoolType,
    now: { utc: banner.endsAt, server: banner.endsAt },
  };
  const first = await t.query(api.gameData.bannersByPool, {
    ...args,
    cursor: null,
  });
  expect(first.page).toHaveLength(50);
  expect(first.isDone).toBe(false);
  const last = await t.query(api.gameData.bannersByPool, {
    ...args,
    cursor: first.continueCursor,
  });
  expect(last.page).toEqual([{ banner, current: false }]);
  expect(last.isDone).toBe(true);
});
