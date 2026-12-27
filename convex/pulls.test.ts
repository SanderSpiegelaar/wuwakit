import { register } from "@convex-dev/better-auth/test";
import { getConvexSize } from "convex/values";
import { convexTest } from "convex-test";
import { assert, expect, test } from "vitest";
import type { ConveneCoverage } from "../packages/shared-types/src/generated/ConveneCoverage";
import type { ConvenePull } from "../packages/shared-types/src/generated/ConvenePull";
import { api, internal } from "./_generated/api";
import { hashToken } from "./devices";
import schema from "./schema";
import { asUser, setup } from "./test.setup";

const path = "/api/sync/pulls";
function pull(
  pulledAt: number,
  timeOrdinal = 0,
  cardPoolType = 1
): ConvenePull {
  return {
    pullHash: [cardPoolType, pulledAt, timeOrdinal]
      .map((n) => n.toString(16).padStart(8, "0"))
      .join("")
      .padStart(64, "0"),
    cardPoolType,
    pulledAt,
    timeOrdinal,
    serverRegion: "EU",
    rawServerTime: "2026-12-01 12:00:00",
    name: "Example",
    qualityLevel: 4,
    resourceId: 1234,
  };
}
function complete(
  lastImportAt: number,
  oldestPullAt?: number,
  cardPoolType = 1
): ConveneCoverage {
  return {
    cardPoolType,
    lastImportAt,
    lastImportOutcome: "complete",
    ...(oldestPullAt === undefined ? {} : { oldestPullAt }),
  };
}
async function pair(t = setup(), name = "alice") {
  const user = await asUser(t, name);
  const token = await user.action(api.devices.pair, { deviceName: "desktop" });
  assert(token);
  const post = (body: unknown) =>
    t.fetch(path, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  async function send(pulls: ConvenePull[], ...rows: ConveneCoverage[]) {
    const response = await post({ schemaVersion: 1, pulls, coverage: rows });
    assert(response.ok);
    return response.json();
  }
  const coverage = () => user.query(api.account.listCoverage);
  const page = (cardPoolType = 1, cursor: string | null = null) =>
    user.query(api.account.listPulls, {
      cardPoolType,
      paginationOpts: { cursor, numItems: 10 },
    });
  return { user, send, coverage, page, post, token };
}

test("overlap preserves ten same-time positions, existing data and pagination", async () => {
  const { send, page, coverage } = await pair();
  const ten = Array.from({ length: 10 }, (_, i) => pull(10, i));
  expect(await send([...ten, ten[9]], complete(20, 10))).toEqual({
    inserted: 10,
    existing: 1,
  });
  expect(
    await send([{ ...ten[9], name: "Changed" }, pull(21)], complete(30, 10))
  ).toEqual({ inserted: 1, existing: 1 });
  const first = await page();
  expect(first.page).toEqual(ten);
  expect((await page(1, first.continueCursor)).page).toEqual([pull(21)]);
  expect(await coverage()).toEqual([complete(30, 10)]);
});

test("first chunk checks the gap before insertion, replay and late delivery preserve completion", async () => {
  const { send, coverage } = await pair();
  await send([pull(1)], complete(2, 1));
  const first = {
    ...complete(20, 5),
    lastImportOutcome: "in_progress" as const,
    gapEndsAt: 3,
  };
  await send([pull(5)], first);
  const progress = { ...first, oldestPullAt: 1, gapEndsAt: 5 };
  expect(await coverage()).toEqual([progress]);
  await send([pull(5)], first);
  await send([pull(6)]);
  await send([pull(7)], complete(20, 5));
  await send([pull(5)], first);
  expect(await coverage()).toEqual([{ ...complete(20, 1), gapEndsAt: 5 }]);
  await send([pull(8)], { ...complete(30, 8), gapEndsAt: 9 });
  expect(await coverage()).toEqual([{ ...complete(30, 1), gapEndsAt: 9 }]);
});

test("empty imports only mark populated pools and stale coverage never drops pulls", async () => {
  const { send, coverage, page } = await pair();
  await send([pull(2)], complete(3, 2));
  await send([], complete(10), complete(10, undefined, 2));
  await send([pull(1), pull(1, 0, 2)], { ...complete(5, 1), gapEndsAt: 4 });
  expect(await coverage()).toEqual([
    { ...complete(10, 2), gapEndsAt: 10 },
    complete(10, undefined, 2),
  ]);
  expect((await page()).page).toEqual([pull(1), pull(2)]);
  expect((await page(2)).page).toEqual([pull(1, 0, 2)]);
});

test("failure leaves an active import untouched and otherwise records failure", async () => {
  const { send, coverage } = await pair();
  const first = {
    ...complete(10, 1),
    lastImportOutcome: "in_progress" as const,
  };
  const failed = { ...complete(20), lastImportOutcome: "failed" as const };
  await send([pull(1)], first);
  await send([], { ...failed, gapEndsAt: 15 });
  expect(await coverage()).toEqual([first]);
  await send([], complete(10, 1));
  await send([], { ...failed, lastImportAt: 10 });
  expect(await coverage()).toEqual([complete(10, 1)]);
  await send([], failed);
  expect(await coverage()).toEqual([{ ...failed, oldestPullAt: 1 }]);
});

test("hashes and reads are tenant-scoped, only switching accounts clears history", async () => {
  const t = setup();
  const a = await pair(t);
  const b = await pair(t, "bob");
  await a.send([pull(1)], complete(2, 1));
  const other = { ...pull(1), name: "Bob" };
  expect(await b.send([other], complete(3, 1))).toEqual({
    inserted: 1,
    existing: 0,
  });
  expect((await a.page()).page).toEqual([pull(1)]);
  expect(
    await a.user.action(api.devices.pair, { deviceName: "new" })
  ).toBeNull();
  await a.user.action(api.devices.pair, {
    deviceName: "new",
    sameGameAccount: true,
  });
  expect((await a.page()).page).toEqual([pull(1)]);
  expect(await a.coverage()).toEqual([complete(2, 1)]);
  expect((await a.post({})).status).toBe(401);
  expect(
    await t.mutation(internal.pulls.applyPulls, {
      tokenHash: await hashToken(a.token),
      pulls: [pull(4)],
      coverage: [],
    })
  ).toBeNull();
  await a.user.action(api.devices.pair, {
    deviceName: "other",
    sameGameAccount: false,
  });
  expect((await a.page()).page).toEqual([]);
  expect(await a.coverage()).toEqual([]);
  expect((await b.page()).page).toEqual([other]);
  expect(await b.coverage()).toEqual([complete(3, 1)]);
});

test("rejects unknown fields, sensitive text and invalid entries atomically", async () => {
  const { post, page, coverage } = await pair();
  const base = {
    schemaVersion: 1,
    pulls: [pull(2)],
    coverage: [complete(3, 2)],
  };
  await Promise.all(
    [
      { ...base, userId: "bob" },
      { ...base, pulls: new Array(251).fill(pull(1)) },
    ].map(async (body) => {
      expect((await post(body)).status).toBe(400);
    })
  );
  await Promise.all(
    [
      { ...pull(3), player_id: 1 },
      { ...pull(3), name: "https://example.test/" },
      pull(1),
      { ...pull(2), resourceId: 3 },
      { ...pull(3), pullHash: "bad" },
      { ...pull(3), timeOrdinal: -1 },
    ].map(async (bad) => {
      const response = await post({ ...base, pulls: [pull(2), bad, null] });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ list: "pulls", index: 1 });
    })
  );
  const newer = await post({ ...base, schemaVersion: 2, future: true });
  expect(newer.status).toBe(400);
  expect((await newer.json()).error.code).toBe("UNSUPPORTED_SCHEMA_VERSION");
  const response = await post({
    ...base,
    coverage: [
      complete(3, 2),
      { ...complete(4), historyUrl: "https://example.test/" },
    ],
  });
  expect(await response.json()).toMatchObject({
    list: "coverage",
    index: 1,
    error: { code: "UNKNOWN_FIELD" },
  });
  expect((await page()).page).toEqual([]);
  expect(await coverage()).toEqual([]);
});

test("250 pulls and their replay fit the transaction limits", async () => {
  const t = convexTest({
    schema,
    modules: import.meta.glob("./**/*.{ts,js}"),
    transactionLimits: true,
  });
  register(t);
  const { send } = await pair(t);
  const pulls = Array.from({ length: 250 }, (_, i) => pull(i));
  const row = complete(300, 0);
  const bytes = getConvexSize({
    tokenHash: "0".repeat(64),
    pulls,
    coverage: [row],
  });

  expect(bytes).toBeLessThan(16 * 1024 * 1024);
  expect(await send(pulls, row)).toEqual({ inserted: 250, existing: 0 });
  expect(await send(pulls, row)).toEqual({ inserted: 0, existing: 250 });
});
