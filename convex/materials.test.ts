import { assert, expect, test } from "vitest";
import { api } from "./_generated/api";
import { asUser, setup } from "./test.setup";

const { listMaterials, setMaterial } = api.account;
const { pair, pairingState, revoke } = api.devices;
const itemId = 42;
const balance = { itemId, quantity: 7 };

async function fixture() {
  const t = setup();
  const version = "A";
  const patch = await t.run(async ({ db }) => {
    await db.insert("gameEntities", {
      version,
      kind: "item",
      gameId: itemId,
      slug: "ore",
      payloadJson: "{}",
    });
    return db.insert("gameVersions", {
      version,
      gameDataUrl: "game.json",
      gameDataHash: "hash",
      releasedAt: 1,
      isActive: true,
    });
  });
  return { t, patch, user: await asUser(t, "alice") };
}

test("material reads and writes require a session", async () => {
  const t = setup();
  await expect(t.query(listMaterials)).rejects.toThrow("Unauthenticated");
  await expect(t.mutation(setMaterial, balance)).rejects.toThrow(
    "Unauthenticated"
  );
});

test("quick edits keep one balance, including zero, until explicitly cleared", async () => {
  const { user, t } = await fixture();
  const maximum = { itemId, quantity: Number.MAX_SAFE_INTEGER };
  await Promise.all([
    user.mutation(setMaterial, balance),
    user.mutation(setMaterial, maximum),
  ]);
  expect(await user.query(listMaterials)).toStrictEqual([maximum]);
  await user.mutation(setMaterial, { itemId, quantity: 0 });
  expect(await user.query(listMaterials)).toStrictEqual([
    { itemId, quantity: 0 },
  ]);
  await user.mutation(setMaterial, { itemId, quantity: null });
  expect(await user.query(listMaterials)).toEqual([]);
  expect(await t.run(({ db }) => db.query("materials").unique())).toBeNull();
});

test("invalid quantities cannot overwrite the saved balance", async () => {
  const { user } = await fixture();
  await user.mutation(setMaterial, balance);
  const invalid = [
    -1,
    0.5,
    Number.MAX_SAFE_INTEGER + 1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ];
  await Promise.all(
    invalid.map((quantity) =>
      expect(user.mutation(setMaterial, { itemId, quantity })).rejects.toThrow(
        "INVALID_QUANTITY"
      )
    )
  );
  expect(await user.query(listMaterials)).toEqual([balance]);
});

test("a removed item is hidden and can only be cleared", async () => {
  const { user, t, patch } = await fixture();
  await user.mutation(setMaterial, balance);
  await t.run(async ({ db }) => {
    await db.patch(patch, { isActive: false });
    await db.insert("gameVersions", {
      version: "B",
      gameDataUrl: "game.json",
      gameDataHash: "new",
      releasedAt: 2,
      isActive: true,
    });
    await db.insert("gameEntities", {
      version: "B",
      kind: "weapon",
      gameId: itemId,
      slug: "sword",
      payloadJson: "{}",
    });
  });
  expect(await user.query(listMaterials)).toEqual([]);
  await expect(user.mutation(setMaterial, balance)).rejects.toThrow(
    "UNKNOWN_ITEM"
  );
  await user.mutation(setMaterial, { itemId, quantity: null });
  expect((await user.query(pairingState)).hasData).toBe(false);
});

test("only switching game accounts clears the pairing user's balances", async () => {
  const { user, t } = await fixture();
  const other = await asUser(t, "bob");
  const desktop = { deviceName: "Desktop" };
  await other.mutation(setMaterial, balance);
  await user.mutation(setMaterial, { itemId, quantity: 1 });
  expect(await user.action(pair, desktop)).toBeNull();
  await user.action(pair, { ...desktop, sameGameAccount: true });
  expect(await user.query(listMaterials)).toEqual([{ itemId, quantity: 1 }]);
  const { device } = await user.query(pairingState);
  assert(device);
  await user.mutation(setMaterial, { itemId, quantity: 2 });
  await user.mutation(revoke, { deviceId: device.deviceId });
  expect(await user.query(listMaterials)).toEqual([{ itemId, quantity: 2 }]);
  await user.action(pair, { ...desktop, sameGameAccount: false });
  expect(await user.query(listMaterials)).toEqual([]);
  expect(await other.query(listMaterials)).toEqual([balance]);
});
