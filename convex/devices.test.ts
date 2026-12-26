import { assert, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import { accountRow } from "./account";
import { requireUserId } from "./auth";
import { resolveDevice } from "./devices";
import { asUser, setup } from "./test.setup";

const { pair, pairingState, revoke } = api.devices;
const tokenPattern = /^[a-f0-9]{64}$/u;
const desktop = { deviceName: "Desktop" };
const replacement = { deviceName: "Laptop", sameGameAccount: true };
type User = Awaited<ReturnType<typeof asUser>>;

async function seed(user: User, count = 1) {
  await user.run(async (ctx) => {
    const id = await requireUserId(ctx);
    await Promise.all(
      Array.from({ length: count }, (_, i) =>
        ctx.db.insert(
          "echoes",
          accountRow(id, { instanceId: String(i), echoId: 100 })
        )
      )
    );
    await ctx.db.insert(
      "weapons",
      accountRow(id, { instanceId: "1", weaponId: 23 })
    );
    await ctx.db.insert("resonators", accountRow(id, { resonatorId: 1 }));
  });
}

async function hash(token: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
}

test("only the action returns the token and only its owner can see or revoke the device", async () => {
  const t = setup();
  const a = await asUser(t, "alice");
  const b = await asUser(t, "bob");
  const token = await a.action(pair, desktop);
  assert(token);
  expect(token).toMatch(tokenPattern);
  const tokenHash = await hash(token);
  const row = await t.run((ctx) => resolveDevice(ctx, tokenHash));
  assert(row);
  expect(row).toMatchObject({ ...desktop, tokenHash });
  expect(JSON.stringify(row).includes(token)).toBe(false);
  const deviceId = row._id;
  const state = await a.query(pairingState);
  expect(state).toEqual({
    device: { ...desktop, deviceId, createdAt: row.createdAt },
    hasData: false,
  });
  await seed(a);
  expect(await b.query(pairingState)).toEqual({ device: null, hasData: false });
  await b.mutation(revoke, { deviceId });
  expect((await a.query(pairingState)).device).toEqual(state.device);
  await a.mutation(revoke, { deviceId });
  expect(await a.query(pairingState)).toEqual({ device: null, hasData: true });
  expect(await t.run((ctx) => resolveDevice(ctx, tokenHash))).toBeNull();
});

test("no answer leaves the device and inventory untouched", async () => {
  const a = await asUser(setup(), "alice");
  await a.action(pair, desktop);
  await seed(a);
  const before = await a.query(pairingState);
  expect(await a.action(pair, desktop)).toBeNull();
  expect(await a.query(pairingState)).toEqual(before);
  expect(await a.run((ctx) => ctx.db.query("echoes").unique())).toBeTruthy();
});

test("interrupted replacement clears 500 of 1200 Echoes, retry finishes only this account", async () => {
  const t = setup();
  const a = await asUser(t, "alice");
  const b = await asUser(t, "bob");
  await a.action(pair, desktop);
  await seed(a, 1200);
  await seed(b);
  await a.mutation(internal.devices.beginPair, { sameGameAccount: true });
  expect(
    await a.mutation(internal.devices.advancePair, {
      ...replacement,
      tokenHash: "unused",
    })
  ).toBe(false);
  expect(await a.query(pairingState)).toEqual({ device: null, hasData: true });
  expect(await t.run((ctx) => ctx.db.query("echoes").collect())).toHaveLength(
    701
  );
  await a.action(pair, replacement);
  expect(await a.query(pairingState)).toMatchObject({
    device: { deviceName: "Laptop" },
    hasData: false,
  });
  await b.run(async (ctx) => {
    const userId = await requireUserId(ctx);
    await Promise.all(
      (["echoes", "weapons", "resonators"] as const).map(async (table) => {
        expect((await ctx.db.query(table).unique())?.userId).toBe(userId);
      })
    );
  });
});

test("overlapping pairing actions leave exactly one usable token", async () => {
  const t = setup();
  const a = await asUser(t, "alice");
  await seed(a);
  const results = await Promise.allSettled([
    a.action(pair, replacement),
    a.action(pair, { ...desktop, sameGameAccount: false }),
  ]);
  const row = await t.run((ctx) => ctx.db.query("syncTokens").unique());
  const hashes = await Promise.all(
    results.flatMap((result) =>
      result.status === "fulfilled" && result.value ? [hash(result.value)] : []
    )
  );
  expect(hashes.filter((h) => h === row?.tokenHash)).toHaveLength(1);
  await seed(a);
  await expect(
    a.mutation(internal.devices.advancePair, {
      ...replacement,
      tokenHash: "stale",
    })
  ).rejects.toThrow("Already paired");
  expect((await a.query(pairingState)).hasData).toBe(true);
});

test("anonymous callers cannot inspect or pair a device", async () => {
  const t = setup();
  await expect(t.query(pairingState)).rejects.toThrow("Unauthenticated");
  await expect(t.action(pair, desktop)).rejects.toThrow("Unauthenticated");
});
