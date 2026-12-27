import { assert, expect, test } from "vitest";
import { api } from "./_generated/api";
import { IMPORT_LIMIT } from "./account";
import { asUser, setup } from "./test.setup";

const { applyImport } = api.account;
const echo = {
  instanceId: crypto.randomUUID(),
  echoId: 10,
  equippedBy: 1,
  equippedSlot: 2,
};
const weapon = { instanceId: crypto.randomUUID(), weaponId: 20, equippedBy: 1 };
const resonator = { resonatorId: 1, forte: { skill: 5 } };
const batch = { echoes: [echo], weapons: [weapon], resonators: [resonator] };

function inventory(t: ReturnType<typeof setup>) {
  return t.run(async (ctx) => ({
    echoes: await ctx.db.query("echoes").collect(),
    weapons: await ctx.db.query("weapons").collect(),
    resonators: await ctx.db.query("resonators").collect(),
  }));
}

test("replay preserves every timestamp and a partial import writes only changed rows", async () => {
  const t = setup();
  const user = await asUser(t, "a");
  expect(await user.mutation(applyImport, batch)).toBe(3);
  const before = await inventory(t);
  expect(await user.mutation(applyImport, batch)).toBe(0);
  expect(await inventory(t)).toEqual(before);
  expect(
    await user.mutation(applyImport, {
      echoes: [],
      weapons: [weapon],
      resonators: [{ ...resonator, level: 50 }],
    })
  ).toBe(1);
  const after = await inventory(t);
  expect(after.echoes).toEqual(before.echoes);
  expect(after.weapons).toEqual(before.weapons);
  expect(after.resonators[0].forte).toEqual({ skill: 5 });
});

test("rejects malformed or invalid records by index without applying any changes", async () => {
  const t = setup();
  const user = await asUser(t, "a");
  await user.mutation(applyImport, batch);
  const before = await inventory(t);
  const changes = {
    echoes: [{ ...echo, locked: true }],
    weapons: [{ ...weapon, rank: 2 }],
  };
  await expect(
    user.mutation(applyImport, {
      ...changes,
      resonators: [resonator, { resonatorId: 2, resonanceChain: 7 }],
    })
  ).rejects.toMatchObject({ data: { code: "INVALID_RECORD", index: 1 } });
  await expect(
    user.mutation(applyImport, { ...batch, echoes: [{ ...echo, userId: "b" }] })
  ).rejects.toMatchObject({ data: { code: "INVALID_RECORD", index: 0 } });
  expect(await inventory(t)).toEqual(before);
});

test.each<[string, Record<string, unknown[]>]>([
  [
    "DUPLICATE_INSTANCE_ID",
    { weapons: [{ ...weapon, instanceId: echo.instanceId }] },
  ],
  [
    "DUPLICATE_ECHO_SLOT",
    { echoes: [echo, { ...echo, instanceId: crypto.randomUUID() }] },
  ],
  [
    "DUPLICATE_WEAPON_OWNER",
    { weapons: [weapon, { ...weapon, instanceId: crypto.randomUUID() }] },
  ],
  ["DUPLICATE_RESONATOR", { resonators: [resonator, resonator] }],
])("rejects %s", async (reason, records) => {
  const user = await asUser(setup(), "a");
  await expect(
    user.mutation(applyImport, { ...batch, ...records })
  ).rejects.toThrow(reason);
});

test("counts all three arrays before validating or writing", async () => {
  const t = setup();
  const user = await asUser(t, "a");
  const echoes = Array.from({ length: IMPORT_LIMIT - 2 }, () => ({}));
  await expect(
    user.mutation(applyImport, { ...batch, echoes })
  ).rejects.toThrow("INVALID_RECORD");
  await expect(
    user.mutation(applyImport, { ...batch, echoes: [...echoes, {}] })
  ).rejects.toThrow("TOO_MANY_RECORDS");
  expect(await inventory(t)).toEqual({
    echoes: [],
    weapons: [],
    resonators: [],
  });
});

test("requires a session and blocks a paired desktop until revoke", async () => {
  const t = setup();
  await expect(t.mutation(applyImport, batch)).rejects.toThrow(
    "Unauthenticated"
  );
  const user = await asUser(t, "a");
  await user.action(api.devices.pair, { deviceName: "Desktop" });
  const { device } = await user.query(api.devices.pairingState, {});
  assert(device);
  await expect(user.mutation(applyImport, batch)).rejects.toThrow(
    "DEVICE_PAIRED"
  );
  await user.mutation(api.devices.revoke, { deviceId: device.deviceId });
  expect(await user.mutation(applyImport, batch)).toBe(3);
});

test("swaps preserve both assignments and omitted occupants lose only their position", async () => {
  const t = setup();
  const a = await asUser(t, "a");
  const b = await asUser(t, "b");
  await b.mutation(applyImport, batch);
  const other = await inventory(t);
  const second = { ...echo, instanceId: crypto.randomUUID(), equippedBy: 2 };
  await a.mutation(applyImport, { ...batch, echoes: [echo, second] });
  const swapped = [
    { ...echo, equippedBy: 2 },
    { ...second, equippedBy: 1 },
  ];
  expect(await a.mutation(applyImport, { ...batch, echoes: swapped })).toBe(2);
  const page = { paginationOpts: { cursor: null, numItems: 10 } };
  expect((await a.query(api.account.listEchoes, page)).page).toEqual(
    expect.arrayContaining(swapped)
  );
  const nextEcho = { ...echo, instanceId: crypto.randomUUID() };
  const nextWeapon = { ...weapon, instanceId: crypto.randomUUID() };
  expect(
    await a.mutation(applyImport, {
      echoes: [nextEcho],
      weapons: [nextWeapon],
      resonators: [],
    })
  ).toBe(4);
  expect((await a.query(api.account.listEchoes, page)).page).toEqual(
    expect.arrayContaining([
      swapped[0],
      nextEcho,
      { instanceId: second.instanceId, echoId: 10 },
    ])
  );
  expect((await a.query(api.account.listWeapons, page)).page).toEqual(
    expect.arrayContaining([
      nextWeapon,
      { instanceId: weapon.instanceId, weaponId: 20 },
    ])
  );
  const after = await inventory(t);
  expect(after.echoes).toContainEqual(other.echoes[0]);
  expect(after.weapons).toContainEqual(other.weapons[0]);
  expect(after.resonators).toContainEqual(other.resonators[0]);
});
