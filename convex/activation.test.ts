import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { setup } from "./test.setup";

const a = { version: "A", gameDataUrl: "a.json", gameDataHash: "a" };
const b = {
  version: "B",
  gameDataUrl: "b.json",
  gameDataHash: "b",
  manifestUrl: "manifest.json",
  manifestHash: "hash",
};
const latest = "/api/manifest/latest";
const path = "/api/ingest/activate";
const headers = { Authorization: "Bearer local-test" };

beforeEach(() => {
  vi.stubEnv("INGEST_API_SECRET", "local-test");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

async function publications() {
  const t = setup();
  await t.run(async ({ db }) => {
    await db.insert("gameVersions", { ...a, releasedAt: 1, isActive: false });
    await db.insert("gameVersions", { ...b, releasedAt: 2, isActive: false });
  });
  async function activate(version: string) {
    const response = await t.fetch(path, {
      method: "POST",
      headers,
      body: JSON.stringify({ version }),
    });
    return response.status;
  }
  return { t, activate };
}

test("activation requires ingest authorization and a strict version body", async () => {
  const { t } = await publications();
  const method = "POST";
  const body = JSON.stringify({ version: "A" });
  expect((await t.fetch(path, { method, body })).status).toBe(401);
  expect(
    (
      await t.fetch(path, {
        method,
        headers,
        body: '{"version":"A","isActive":true}',
      })
    ).status
  ).toBe(400);
  expect((await t.fetch(latest)).status).toBe(404);
});

test("switching and retrying leave only B active, then rollback restores A", async () => {
  const { t, activate } = await publications();
  expect(await activate("A")).toBe(200);
  expect(await activate("B")).toBe(200);
  expect(await activate("B")).toBe(200);
  const rows = await t.run(({ db }) => db.query("gameVersions").collect());
  expect(rows.filter((row) => row.isActive).map((row) => row.version)).toEqual([
    "B",
  ]);
  expect(await (await t.fetch(latest)).json()).toStrictEqual(b);
  expect(await activate("A")).toBe(200);
  expect(await (await t.fetch(latest)).json()).toStrictEqual(a);
});

test("an unknown version leaves the last publication available", async () => {
  const { t, activate } = await publications();
  expect(await activate("A")).toBe(200);
  expect(await activate("missing")).toBe(404);
  expect(await (await t.fetch(latest)).json()).toStrictEqual(a);
});

test("slug and paginated kind reads only expose active entities", async () => {
  const { t, activate } = await publications();
  const row = {
    version: "A",
    kind: "weapon",
    gameId: 1,
    slug: "one",
    payloadJson: "{}",
  } as const;
  await t.run(async ({ db }) => {
    await db.insert("gameEntities", row);
    await db.insert("gameEntities", { ...row, gameId: 2, slug: "two" });
    await db.insert("gameEntities", { ...row, kind: "item", slug: "item" });
    await db.insert("gameEntities", { ...row, version: "B", slug: "hidden" });
  });
  const bySlug = (slug: string) => t.query(api.gameData.entityBySlug, { slug });
  const list = (cursor: string | null = null) =>
    t.query(api.gameData.entitiesByKind, {
      kind: "weapon",
      paginationOpts: { cursor, numItems: 1 },
    });
  expect(await bySlug("one")).toBeNull();
  expect((await list()).page).toEqual([]);
  expect(await activate("A")).toBe(200);
  expect(await bySlug("one")).toMatchObject(row);
  expect(await bySlug("hidden")).toBeNull();
  const first = await list();
  expect(first.page).toMatchObject([row]);
  const second = await list(first.continueCursor);
  expect(second.page).toMatchObject([{ slug: "two" }]);
  expect(second.isDone).toBe(true);
  expect(await activate("B")).toBe(200);
  expect(await bySlug("one")).toBeNull();
  expect((await list()).page).toMatchObject([{ slug: "hidden" }]);
});
