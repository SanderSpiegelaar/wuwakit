import { register } from "@convex-dev/better-auth/test";
import { getConvexSize } from "convex/values";
import { convexTest } from "convex-test";
import { assert, expect, test, vi } from "vitest";
import type { DiffRequest } from "../packages/shared-types/src/generated/DiffRequest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { asUser, setup } from "./test.setup";

const path = "/api/sync/diff";
const page = { paginationOpts: { cursor: null, numItems: 250 } };
const a = "00000000-0000-4000-8000-000000000001";
const b = "00000000-0000-4000-8000-000000000002";
const c = "00000000-0000-4000-8000-000000000003";
const d = "00000000-0000-4000-8000-000000000004";
const probe = {
  schemaVersion: 1,
  patch: "any",
  batchId: "probe",
  changes: [],
} satisfies DiffRequest;
function echo(id = a, fields = {}) {
  return {
    op: "upsert",
    kind: "echo",
    id,
    record: { instanceId: id, echoId: 10, ...fields },
  } as const;
}
function weapon(id: string, equippedBy: number) {
  return {
    op: "upsert",
    kind: "weapon",
    id,
    record: { instanceId: id, weaponId: 20, equippedBy },
  } as const;
}
const resonator = {
  op: "upsert",
  kind: "resonator",
  id: "42",
  record: { resonatorId: 42 },
} as const;
const remove = { op: "remove", kind: "echo", id: a } as const;

async function pair(t: ReturnType<typeof setup>, name = "alice") {
  const user = await asUser(t, name);
  const token = await user.action(api.devices.pair, { deviceName: "desktop" });
  assert(token);
  const { device } = await user.query(api.devices.pairingState);
  assert(device);
  const headers = { Authorization: `Bearer ${token}` };
  const post = (body: unknown) =>
    t.fetch(path, { method: "POST", headers, body: JSON.stringify(body) });
  const send = (batchId: string, ...changes: unknown[]) =>
    post({ ...probe, batchId, changes });
  const revoke = () =>
    user.mutation(api.devices.revoke, { deviceId: device.deviceId });
  return { user, headers, post, send, revoke, deviceId: device.deviceId };
}

test("retry returns the stored result without touching timestamps or duplicating account rows", async () => {
  const t = setup();
  const { user, send } = await pair(t);
  const items = [echo(), weapon(b, 42), resonator];
  const result = { batchId: "1", applied: [a, b, "42"] };
  expect(await (await send("1", ...items)).json()).toEqual(result);
  const snapshot = () =>
    t.run(async (ctx) => ({
      echoes: await ctx.db.query("echoes").collect(),
      weapons: await ctx.db.query("weapons").collect(),
      resonators: await ctx.db.query("resonators").collect(),
      batches: await ctx.db.query("syncBatches").collect(),
      lastUsedAt: (await ctx.db.query("syncTokens").unique())?.lastUsedAt,
    }));
  const before = await snapshot();
  expect(before.lastUsedAt).toBeTypeOf("number");
  expect(before.batches).toHaveLength(1);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.advanceTimersByTime(1000);
    expect(await (await send("1", ...items)).json()).toEqual(result);
    expect(await snapshot()).toEqual(before);
  } finally {
    vi.useRealTimers();
  }
  expect((await user.query(api.account.listEchoes, page)).page).toEqual([
    items[0].record,
  ]);
  expect((await user.query(api.account.listWeapons, page)).page).toEqual([
    items[1].record,
  ]);
  expect((await user.query(api.account.listResonators, page)).page).toEqual([
    resonator.record,
  ]);
});

test("late replay preserves the newer replacement and omitted locked stays unknown", async () => {
  const { send, user } = await pair(setup());
  const first = () => send("1", echo(a, { locked: true }));
  expect((await first()).status).toBe(200);
  expect((await first()).status).toBe(200);
  const next = echo(a, { level: 5 });
  expect((await send("2", next)).status).toBe(200);
  expect((await first()).status).toBe(200);
  expect((await user.query(api.account.listEchoes, page)).page).toStrictEqual([
    next.record,
  ]);
});

test("a single commit swaps Echo slots and identical weapons without exposing duplicate owners", async () => {
  const t = setup();
  const { send } = await pair(t);
  const swap = (id: string, x: number, y: number) =>
    send(
      id,
      echo(a, { equippedBy: x, equippedSlot: 1 }),
      echo(b, { equippedBy: y, equippedSlot: 1 }),
      weapon(c, x),
      weapon(d, y)
    );
  const owners = () =>
    t.run(async (ctx) => {
      const echoes = await ctx.db
        .query("echoes")
        .withIndex("by_user_instance")
        .collect();
      const weapons = await ctx.db
        .query("weapons")
        .withIndex("by_user_instance")
        .collect();
      return [
        echoes.map((e) => e.equippedBy),
        weapons.map((w) => w.equippedBy),
      ];
    });
  const initial = [
    [1, 2],
    [1, 2],
  ];
  const swapped = [
    [2, 1],
    [2, 1],
  ];
  expect((await swap("1", 1, 2)).status).toBe(200);
  expect(await owners()).toEqual(initial);
  const [response, during] = await Promise.all([swap("2", 2, 1), owners()]);
  expect(response.status).toBe(200);
  expect([initial, swapped]).toContainEqual(during);
  expect(await owners()).toEqual(swapped);
});

test("rejects Echo and weapon instance IDs that collide in a batch or stored rows", async () => {
  const t = setup();
  const { send } = await pair(t);
  const inventory = () =>
    t.run(async (ctx) => ({
      echoes: await ctx.db.query("echoes").collect(),
      weapons: await ctx.db.query("weapons").collect(),
      batches: await ctx.db.query("syncBatches").collect(),
    }));
  const conflict = await send("1", echo(a), weapon(a, 42));
  expect(conflict.status).toBe(400);
  expect(await conflict.json()).toEqual({
    error: {
      code: "DUPLICATE_INSTANCE_ID",
      path: "changes[1]",
      message: "Instance ID already used",
    },
    index: 1,
  });
  expect(await inventory()).toEqual({ echoes: [], weapons: [], batches: [] });

  expect((await send("2", echo(a))).status).toBe(200);
  const existing = await send("3", weapon(a, 42));
  expect(existing.status).toBe(400);
  expect(await existing.json()).toMatchObject({ index: 0 });
  expect(await inventory()).toMatchObject({
    echoes: [{ instanceId: a }],
    weapons: [],
    batches: [{ batchId: "2" }],
  });

  expect((await send("4", weapon(c, 42))).status).toBe(200);
  const reverse = await send("5", echo(c));
  expect(reverse.status).toBe(400);
  expect(await reverse.json()).toMatchObject({
    error: { path: "changes[0]" },
    index: 0,
  });
  expect(await inventory()).toMatchObject({
    echoes: [{ instanceId: a }],
    weapons: [{ instanceId: c }],
    batches: [{ batchId: "2" }, { batchId: "4" }],
  });
});

test("first bad change rejects all writes, then the remaining changes succeed in order", async () => {
  const t = setup();
  const { send, user } = await pair(t);
  const last = echo(a, { locked: true });
  const valid = [remove, echo(), remove, last];
  const response = await send(
    "bad",
    ...valid.slice(0, 3),
    echo(b, { level: 26 }),
    null
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    index: 3,
    error: { code: "INVALID_LEVEL", path: "changes[3]" },
  });
  expect(await t.run((ctx) => ctx.db.query("syncBatches").first())).toBeNull();
  expect(await t.run((ctx) => ctx.db.query("echoes").first())).toBeNull();
  expect(
    (await user.query(api.devices.pairingState)).device?.lastUsedAt
  ).toBeUndefined();
  expect(await (await send("new", ...valid)).json()).toEqual({
    batchId: "new",
    applied: [a, a, a, a],
  });
  expect((await user.query(api.account.listEchoes, page)).page).toEqual([
    last.record,
  ]);
});

test("whole-request errors omit index, malformed changes identify it, and an empty probe succeeds", async () => {
  const { post, send } = await pair(setup());
  const invalidBodies = [
    { ...probe, schemaVersion: 2 },
    { ...probe, patch: 1 },
    { ...probe, userId: "bob" },
    { ...probe, changes: new Array(251).fill(remove) },
    { ...probe, batchId: "x".repeat(1025) },
  ];
  await Promise.all(
    invalidBodies.map(async (body) => {
      const response = await post(body);
      expect(response.status).toBe(400);
      expect(await response.json()).not.toHaveProperty("index");
    })
  );
  const invalidItems = [
    { ...remove, op: "upsert" },
    { ...echo(), id: b },
    { ...resonator, id: "042" },
    { ...remove, id: "bad" },
    { ...remove, userId: "bob" },
    echo(a, { userId: "bob" }),
    { ...remove, record: echo().record },
  ];
  await Promise.all(
    invalidItems.map(async (item) => {
      const response = await send("bad", item);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ index: 0 });
    })
  );
  const response = await post(probe);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ batchId: "probe", applied: [] });
});

test("same batch and inventory IDs are independent across users", async () => {
  const t = setup();
  const alice = await pair(t);
  const bob = await pair(t, "bob");
  const items = [echo(), weapon(b, 42), resonator];
  expect((await bob.send("1", ...items)).status).toBe(200);
  expect(
    (
      await alice.send("1", echo(a, { locked: true }), weapon(b, 1), {
        ...resonator,
        record: { resonatorId: 42, level: 5 },
      })
    ).status
  ).toBe(200);
  expect(
    (
      await alice.send(
        "2",
        remove,
        { ...remove, kind: "weapon", id: b },
        { ...remove, kind: "resonator", id: "42" }
      )
    ).status
  ).toBe(200);
  expect((await alice.user.query(api.devices.pairingState)).hasData).toBe(
    false
  );
  expect((await bob.user.query(api.account.listEchoes, page)).page).toEqual([
    items[0].record,
  ]);
  expect((await bob.user.query(api.account.listWeapons, page)).page).toEqual([
    items[1].record,
  ]);
  expect((await bob.user.query(api.account.listResonators, page)).page).toEqual(
    [resonator.record]
  );
});

test("authentication precedes parsing and a revoke during body read blocks writes and retries", async () => {
  const t = setup();
  const { headers, send, revoke } = await pair(t);
  expect((await t.fetch(path, { method: "POST", body: "{" })).status).toBe(401);
  expect(
    (await t.fetch(path, { method: "POST", headers, body: "{" })).status
  ).toBe(400);
  expect((await send("1")).status).toBe(200);
  const body = new ReadableStream(
    {
      async pull(controller) {
        await revoke();
        controller.enqueue(
          new TextEncoder().encode(
            JSON.stringify({ ...probe, changes: [echo()] })
          )
        );
        controller.close();
      },
    },
    { highWaterMark: 0 }
  );
  const init = { method: "POST", headers, body, duplex: "half" };
  expect((await t.fetch(path, init)).status).toBe(401);
  expect((await send("1")).status).toBe(401);
  expect((await send("2", echo())).status).toBe(401);
  expect(await t.run((ctx) => ctx.db.query("echoes").first())).toBeNull();
  await t.finishInProgressScheduledFunctions();
});

test.each(["revoke", "replace"])(
  "%s clears only that device in chunks after retention removes expired batches",
  async (mode) => {
    vi.useFakeTimers();
    try {
      const t = setup();
      const alice = await pair(t);
      const bob = await pair(t, "bob");
      await bob.send("keep");
      await t.run(async (ctx) => {
        const token = await ctx.db.get("syncTokens", alice.deviceId);
        assert(token);
        await Promise.all(
          Array.from({ length: 252 }, (_, i) =>
            ctx.db.insert("syncBatches", {
              userId: token.userId,
              deviceId: token._id,
              batchId: String(i),
              applied: [],
              createdAt: Date.now() - (i === 0 ? 8 : 7) * 86_400_000,
            })
          )
        );
      });
      expect((await alice.send("fresh")).status).toBe(200);
      const batches = () =>
        t.run((ctx) => ctx.db.query("syncBatches").collect());
      const kept = await batches();
      expect(kept).toHaveLength(253);
      expect(kept.map((row) => row.batchId)).not.toContain("0");
      if (mode === "revoke") {
        await alice.revoke();
      } else {
        await alice.user.action(api.devices.pair, {
          deviceName: "new",
          sameGameAccount: true,
        });
      }
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      expect(await batches()).toMatchObject([
        { deviceId: bob.deviceId, batchId: "keep" },
      ]);
    } finally {
      vi.useRealTimers();
    }
  }
);

test("the daily job clears receipts after 30 days without a new sync", async () => {
  vi.useFakeTimers();
  try {
    const t = setup();
    const alice = await pair(t);
    await t.run(async (ctx) => {
      const token = await ctx.db.get("syncTokens", alice.deviceId);
      assert(token);
      await Promise.all(
        Array.from({ length: 251 }, (_, i) =>
          ctx.db.insert("syncBatches", {
            userId: token.userId,
            deviceId: token._id,
            batchId: String(i),
            applied: [],
            createdAt: Date.now(),
          })
        )
      );
    });
    const clear = async () => {
      await t.mutation(internal.sync.clearOldBatches);
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      return t.run((ctx) => ctx.db.query("syncBatches").collect());
    };
    vi.setSystemTime(Date.now() + 29 * 86_400_000);
    expect(await clear()).toHaveLength(251);
    vi.setSystemTime(Date.now() + 2 * 86_400_000);
    expect(await clear()).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

test("synced Echo pages omit untrusted fingerprints and storage keeps them", async () => {
  const t = setup();
  const { send, user } = await pair(t);
  const fields = {
    cost: 4,
    rarity: 5,
    level: 25,
    sonataId: 1,
    mainStat: { key: "crit_rate", value: 22 },
    substats: [],
    fingerprint: "a".repeat(64),
  } as const;
  expect((await send("1", echo(a, fields))).status).toBe(200);
  const [stored] = await t.run((ctx) => ctx.db.query("echoes").collect());
  expect(stored?.fingerprint).toBe(fields.fingerprint);
  const [listed] = (await user.query(api.account.listEchoes, page)).page;
  expect(listed).toEqual({
    instanceId: a,
    echoId: 10,
    cost: 4,
    rarity: 5,
    level: 25,
    sonataId: 1,
    mainStat: { key: "crit_rate", value: 22 },
    substats: [],
  });
});

test("250 complete Echo inserts and replacements fit transaction limits", async () => {
  const t = convexTest({
    schema,
    modules: import.meta.glob("./**/*.{ts,js}"),
    transactionLimits: true,
  });
  register(t);
  const { send, user } = await pair(t);
  const changes = Array.from({ length: 250 }, (_, i) =>
    echo(crypto.randomUUID(), {
      cost: 4,
      rarity: 5,
      level: 25,
      sonataId: 1,
      mainStat: { key: "crit_rate", value: 22 },
      substats: [
        "crit_dmg",
        "energy_regen",
        "liberation_dmg",
        "heavy_dmg",
        "skill_dmg",
      ].map((key) => ({ key, value: 8.1 })),
      fingerprint: "a".repeat(64),
      equippedBy: i + 1,
      equippedSlot: 1,
      locked: false,
      discarded: false,
    })
  );
  const bytes = getConvexSize({
    tokenHash: "0".repeat(64),
    batchId: "1",
    changes,
  });
  expect(bytes).toBeLessThan(16 * 1024 * 1024);

  expect((await send("1", ...changes)).status).toBe(200);
  expect((await send("2", ...changes)).status).toBe(200);
  expect((await user.query(api.account.listEchoes, page)).page).toHaveLength(
    250
  );
});
