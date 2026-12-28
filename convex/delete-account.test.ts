import { assert, expect, test } from "vitest";
import { api, components, internal } from "./_generated/api";
import type { TableNames } from "./_generated/dataModel";
import { requireUserId } from "./auth";
import schema from "./schema";
import { asUser, setup } from "./test.setup";

const tables = (Object.keys(schema.tables) as TableNames[]).filter(
  (table) => "userId" in schema.tables[table].validator.fields
);

async function seed(t: ReturnType<typeof setup>, name: string) {
  const user = await asUser(t, name);
  const token = await user.action(api.devices.pair, { deviceName: name });
  assert(token);
  const userId = await user.run(async (ctx) => {
    const id = await requireUserId(ctx);
    const device = await ctx.db
      .query("syncTokens")
      .withIndex("by_user", (q) => q.eq("userId", id))
      .unique();
    assert(device);
    const row = { userId: id, updatedAt: 1 };
    await ctx.db.insert("syncBatches", {
      userId: id,
      deviceId: device._id,
      batchId: "first",
      applied: [],
      createdAt: 1,
    });
    await ctx.db.insert("echoes", { ...row, instanceId: "1", echoId: 1 });
    await ctx.db.insert("weapons", { ...row, instanceId: "1", weaponId: 1 });
    await ctx.db.insert("resonators", { ...row, resonatorId: 1 });
    await ctx.db.insert("materials", { ...row, itemId: 1, quantity: 2 });
    await ctx.db.insert("conveneCoverage", {
      userId: id,
      cardPoolType: 1,
      lastImportAt: 1,
      lastImportOutcome: "complete",
    });
    await ctx.db.insert("convenePulls", {
      userId: id,
      cardPoolType: 1,
      pullHash: "a".repeat(64),
      pulledAt: 1,
      timeOrdinal: 0,
      serverRegion: "EU",
      rawServerTime: "2026-12-01 12:00:00",
      name: "Example",
      qualityLevel: 4,
      resourceId: 1,
    });
    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: "account",
        data: { ...row, createdAt: 1, providerId: "discord", accountId: name },
      },
    });
    return id;
  });
  return { user, token, userId };
}

function rows(t: ReturnType<typeof setup>, userId: string) {
  return t.run(async (ctx) => {
    const data = await Promise.all(
      tables.map(async (table) =>
        (await ctx.db.query(table).collect()).filter(
          (row) => "userId" in row && row.userId === userId
        )
      )
    );
    const auth = await Promise.all(
      (["user", "account", "session"] as const).map((model) =>
        ctx.runQuery(components.betterAuth.adapter.findOne, {
          model,
          where: [
            { field: model === "user" ? "_id" : "userId", value: userId },
          ],
        })
      )
    );
    return { data, auth };
  });
}

test("deletion clears every owned table and login only for the session owner", async () => {
  const t = setup();
  const a = await seed(t, "alice");
  const b = await seed(t, "bob");
  const before = await rows(t, b.userId);
  for (const group of before.data) {
    expect(group).toHaveLength(1);
  }
  expect(before.auth.every(Boolean)).toBe(true);
  await expect(t.action(api.devices.deleteAccount)).rejects.toThrow();
  await a.user.action(api.devices.deleteAccount);
  expect(await rows(t, a.userId)).toEqual({
    data: tables.map(() => []),
    auth: [null, null, null],
  });
  expect(await rows(t, b.userId)).toEqual(before);
  await expect(
    a.user.mutation(api.account.applyImport, {
      reviewed: [],
      echoes: [],
      weapons: [],
      resonators: [],
    })
  ).rejects.toThrow();
});

test("a stopped deletion revokes sync immediately and sweeps intervening writes on retry", async () => {
  const t = setup();
  const { user, token, userId } = await seed(t, "alice");
  expect(await user.mutation(internal.devices.deleteAccountStep)).toBe(false);
  const response = await t.fetch("/api/sync/diff", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      schemaVersion: 1,
      patch: "any",
      batchId: "probe",
      changes: [],
    }),
  });
  expect(response.status).toBe(401);
  expect(await user.query(api.devices.pairingState)).toEqual({
    device: null,
    hasData: true,
  });
  await user.mutation(api.account.applyImport, {
    reviewed: [],
    echoes: [{ instanceId: crypto.randomUUID(), echoId: 10 }],
    weapons: [],
    resonators: [],
  });
  await user.action(api.devices.pair, {
    deviceName: "new",
    sameGameAccount: true,
  });
  await user.action(api.devices.deleteAccount);
  expect(await rows(t, userId)).toEqual({
    data: tables.map(() => []),
    auth: [null, null, null],
  });
});
