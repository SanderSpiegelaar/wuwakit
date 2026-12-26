import { afterEach, beforeEach, expect, test, vi } from "vitest";
import entities from "../scripts/ingest/samples/gameEntities.json";
import versions from "../scripts/ingest/samples/gameVersions.json";
import { setup } from "./test.setup";

const secret = "local-ingest-test";
const headers = { Authorization: `Bearer ${secret}` };
const path = "/api/ingest/batch";
const { isActive, ...version } = versions[0];
const [entity] = entities;

beforeEach(() => {
  vi.stubEnv("INGEST_API_SECRET", secret);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

function post(t: ReturnType<typeof setup>, table: string, rows: unknown[]) {
  return t.fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify({ table, rows }),
  });
}

test.each([undefined, "Bearer wrong", secret])(
  "rejects invalid authorization %#",
  async (authorization) => {
    const t = setup();
    const body = JSON.stringify({ table: "gameEntities", rows: entities });

    const response = await t.fetch(path, {
      method: "POST",
      body,
      headers: authorization ? { Authorization: authorization } : {},
    });
    expect(response.status).toBe(401);
    expect(await response.text()).toBe("");
    expect(
      await t.run((ctx) => ctx.db.query("gameEntities").collect())
    ).toEqual([]);
  }
);

test("an unset secret fails closed before parsing or writing", async () => {
  const t = setup();
  vi.stubEnv("INGEST_API_SECRET", undefined);
  expect((await post(t, "gameEntities", entities)).status).toBe(401);
  expect(
    (await t.fetch(path, { method: "POST", headers, body: "{" })).status
  ).toBe(401);
  expect(await t.run((ctx) => ctx.db.query("gameEntities").collect())).toEqual(
    []
  );
});

test("DATA samples replay once per key and activation stays server-owned", async () => {
  const t = setup();
  expect((await post(t, "gameVersions", versions)).status).toBe(400);
  expect(
    (await post(t, "gameVersions", [{ ...version, isActive: true }])).status
  ).toBe(400);
  expect(await t.run((ctx) => ctx.db.query("gameVersions").collect())).toEqual(
    []
  );
  async function upload() {
    expect((await post(t, "gameVersions", [version])).status).toBe(200);
    expect((await post(t, "gameEntities", entities)).status).toBe(200);
  }
  await upload();
  await upload();
  expect(
    await t.run((ctx) => ctx.db.query("gameVersions").collect())
  ).toMatchObject([{ ...version, isActive }]);
  expect(
    await t.run((ctx) => ctx.db.query("gameEntities").collect())
  ).toMatchObject(entities);
});

test("only the same bundle keeps its manifest and every replay keeps activation", async () => {
  const t = setup();
  const id = await t.run((ctx) =>
    ctx.db.insert("gameVersions", {
      ...version,
      isActive: true,
      manifestUrl: "old",
      manifestHash: "old",
    })
  );
  expect((await post(t, "gameVersions", [version])).status).toBe(200);
  expect(
    await t.run((ctx) => ctx.db.query("gameVersions").unique())
  ).toMatchObject({ manifestUrl: "old", manifestHash: "old", isActive: true });
  const updated = { ...version, gameDataHash: "updated" };
  expect((await post(t, "gameVersions", [updated])).status).toBe(200);
  const stored = await t.run((ctx) => ctx.db.query("gameVersions").unique());
  expect(stored).toMatchObject({ ...updated, _id: id, isActive: true });
  expect(stored).not.toHaveProperty("manifestUrl");
  expect(stored).not.toHaveProperty("manifestHash");
});

test("a bad last row prevents earlier replacements and inserts", async () => {
  const t = setup();
  expect((await post(t, "gameEntities", entities)).status).toBe(200);
  const rows = [
    { ...entity, slug: "changed" },
    { ...entity, gameId: 2 },
    { ...entity, kind: "invalid" },
  ];
  expect((await post(t, "gameEntities", rows)).status).toBe(400);
  expect(
    await t.run((ctx) => ctx.db.query("gameEntities").collect())
  ).toMatchObject(entities);
});

test.each([{ gameId: 1.5 }, { gameId: 0 }, { payloadJson: "{" }])(
  "rejects a malformed entity %o",
  async (change) => {
    const t = setup();
    const rows = [entity, { ...entity, ...change }];
    expect((await post(t, "gameEntities", rows)).status).toBe(400);
    expect(
      await t.run((ctx) => ctx.db.query("gameEntities").collect())
    ).toEqual([]);
  }
);

test("last duplicate wins and each part of the entity key matters", async () => {
  const t = setup();
  const distinct = [
    { ...entity, version: "next" },
    { ...entity, kind: "weapon" },
    { ...entity, gameId: 2 },
  ];
  const last = { ...entity, slug: "last" };
  expect(
    (await post(t, "gameEntities", [entity, ...distinct, last])).status
  ).toBe(200);
  expect(
    await t.run((ctx) => ctx.db.query("gameEntities").collect())
  ).toMatchObject([last, ...distinct]);
  const final = { ...version, releasedAt: 123 };
  expect((await post(t, "gameVersions", [version, final])).status).toBe(200);
  expect(
    await t.run((ctx) => ctx.db.query("gameVersions").collect())
  ).toMatchObject([final]);
});

test("rejects unknown tables and malformed JSON", async () => {
  const t = setup();
  expect((await post(t, "other", entities)).status).toBe(400);
  expect(
    (await t.fetch(path, { method: "POST", headers, body: "{" })).status
  ).toBe(400);
});

test("accepts 500 distinct rows and rejects 501", async () => {
  const t = setup();
  const rows = Array.from({ length: 501 }, (_, i) => ({
    ...version,
    version: String(i),
  }));
  expect((await post(t, "gameVersions", rows)).status).toBe(400);
  expect(await t.run((ctx) => ctx.db.query("gameVersions").collect())).toEqual(
    []
  );
  expect((await post(t, "gameVersions", rows.slice(1))).status).toBe(200);
  expect(
    await t.run((ctx) => ctx.db.query("gameVersions").collect())
  ).toHaveLength(500);
});

test("counts UTF-8 bytes even when Content-Length understates the body", async () => {
  const t = setup();
  const json = JSON.stringify({
    table: "gameVersions",
    rows: [{ ...version, version: "é" }],
  });
  const body = json.padEnd(4 * 1024 * 1024 - 1);
  const over = await t.fetch(path, {
    method: "POST",
    headers: { ...headers, "Content-Length": "1" },
    body: `${body} `,
  });
  expect(over.status).toBe(400);
  expect(await t.run((ctx) => ctx.db.query("gameVersions").collect())).toEqual(
    []
  );
  expect((await t.fetch(path, { method: "POST", headers, body })).status).toBe(
    200
  );
});
