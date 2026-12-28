import { assert, expect, test } from "vitest";
import { api } from "./_generated/api";
import { accountRow, IMPORT_LIMIT } from "./account";
import { requireUserId } from "./auth";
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
const batch = {
  reviewed: [],
  echoes: [echo],
  weapons: [weapon],
  resonators: [resonator],
};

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
  expect(
    await user.mutation(applyImport, {
      ...batch,
      reviewed: [weapon, echo, resonator],
    })
  ).toBe(0);
  expect(await inventory(t)).toEqual(before);
  expect(
    await user.mutation(applyImport, {
      reviewed: [weapon, resonator],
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
      reviewed: [echo, weapon, resonator],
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
  expect(
    await a.mutation(applyImport, {
      ...batch,
      echoes: swapped,
      reviewed: [echo, second, weapon, resonator],
    })
  ).toBe(2);
  const page = { paginationOpts: { cursor: null, numItems: 10 } };
  expect((await a.query(api.account.listEchoes, page)).page).toEqual(
    expect.arrayContaining(swapped)
  );
  assert(swapped[1]);
  const nextEcho = { ...echo, instanceId: crypto.randomUUID() };
  const nextWeapon = { ...weapon, instanceId: crypto.randomUUID() };
  expect(
    await a.mutation(applyImport, {
      reviewed: [swapped[1], weapon],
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

test("a stale review cannot replace changed, missing or newly occupied rows", async () => {
  const t = setup();
  const user = await asUser(t, "a");
  await user.mutation(applyImport, batch);
  const before = await inventory(t);
  const next = {
    ...batch,
    echoes: [{ ...echo, instanceId: crypto.randomUUID() }],
    weapons: [{ ...weapon, instanceId: crypto.randomUUID() }],
    resonators: [{ ...resonator, level: 50 }],
  };
  for (const reviewed of [
    [echo, { ...weapon, rank: 2 }, resonator],
    [{ ...echo, locked: true }, weapon, resonator],
    [echo, weapon],
    [echo, weapon, { ...resonator, level: 2 }],
    [echo, weapon, resonator, ...next.weapons],
  ]) {
    // biome-ignore lint/performance/noAwaitInLoops: each failed mutation must leave the same snapshot.
    await expect(
      user.mutation(applyImport, { ...next, reviewed })
    ).rejects.toThrow("CONFLICT");
  }
  const { reviewed: _reviewed, ...legacy } = next;
  // @ts-expect-error Old clients did not send the reviewed rows.
  await expect(user.mutation(applyImport, legacy)).rejects.toThrow();
  expect(await inventory(t)).toEqual(before);
});

test("two tabs cannot both claim the fifth Echo, even without slots", async () => {
  const t = setup();
  const user = await asUser(t, "a");
  const next = () => ({
    instanceId: crypto.randomUUID(),
    echoId: 10,
    equippedBy: 1,
  });
  const save = (echoes: ReturnType<typeof next>[]) =>
    user.mutation(applyImport, {
      reviewed: [],
      echoes,
      weapons: [],
      resonators: [],
    });
  await save(Array.from({ length: 4 }, next));
  await save([next()]);
  const before = await inventory(t);
  await expect(save([next()])).rejects.toThrow("CONFLICT");
  expect(await inventory(t)).toEqual(before);
});

test("an overfilled owner can keep or lose Echoes but cannot take another", async () => {
  const t = setup();
  const user = await asUser(t, "a");
  const echoes = Array.from({ length: 6 }, () => ({
    instanceId: crypto.randomUUID(),
    echoId: 10,
    equippedBy: 1,
  }));
  await user.run(async (ctx) => {
    const userId = await requireUserId(ctx);
    await Promise.all(
      echoes.map((item) => ctx.db.insert("echoes", accountRow(userId, item)))
    );
  });
  const first = echoes[0];
  assert(first);
  const updated = { ...first, locked: true };
  const save = (items: typeof echoes) =>
    user.mutation(applyImport, {
      reviewed: [updated],
      echoes: items,
      weapons: [],
      resonators: [],
    });
  await user.mutation(applyImport, {
    reviewed: [first],
    echoes: [updated],
    weapons: [],
    resonators: [],
  });
  const moved = { ...updated, equippedBy: 2 };
  await expect(
    save([moved, { ...first, instanceId: crypto.randomUUID() }])
  ).rejects.toThrow("CONFLICT");
  await expect(save([moved])).resolves.toBe(1);
});
