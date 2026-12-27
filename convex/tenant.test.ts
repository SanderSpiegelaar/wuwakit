import type { Infer } from "convex/values";
import { expect, expectTypeOf, test } from "vitest";
import type { EchoItem } from "../packages/shared-types/src/generated/EchoItem";
import type { ResonatorState } from "../packages/shared-types/src/generated/ResonatorState";
import type { WeaponItem } from "../packages/shared-types/src/generated/WeaponItem";
import { api } from "./_generated/api";
import { accountRow } from "./account";
import { requireUserId } from "./auth";
import { asUser, setup } from "./test.setup";
import type { echoItem, resonatorState, weaponItem } from "./wos";
import { wosError } from "./wos";

type Resonator = Omit<ResonatorState, "inherentSkills" | "minorNodes"> & {
  inherentSkills?: boolean[];
  minorNodes?: boolean[];
};
expectTypeOf<Infer<typeof echoItem>>().toEqualTypeOf<EchoItem>();
expectTypeOf<Infer<typeof weaponItem>>().toEqualTypeOf<WeaponItem>();
expectTypeOf<Infer<typeof resonatorState>>().toEqualTypeOf<{
  [K in keyof Resonator]: Resonator[K];
}>();

const fixtures = import.meta.glob<string>(
  "../crates/wuwa-schema/tests/golden/account/*/*.{json,code}",
  { eager: true, query: "?raw", import: "default" }
);
test.each(Object.keys(fixtures).filter((path) => path.endsWith(".json")))(
  "Rust WOS %s",
  (path) => {
    const expected = path.includes("/invalid/")
      ? fixtures[path.replace(".json", ".code")].trim()
      : undefined;
    expect(wosError(JSON.parse(fixtures[path]))).toBe(expected);
  }
);

test("a newer document is refused by its version, whatever its fields", () => {
  expect(wosError({ schemaVersion: 2, future: true })).toBe(
    "UNSUPPORTED_SCHEMA_VERSION"
  );
});

test("rejects malformed skill arrays and client-supplied ownership", () => {
  const doc = { schemaVersion: 1, patch: "3.1", echoes: [], weapons: [] };
  for (const fields of [
    { inherentSkills: [true] },
    { minorNodes: new Array(9).fill(false) },
    { userId: "other" },
  ]) {
    expect(
      wosError({ ...doc, resonators: [{ resonatorId: 1, ...fields }] })
    ).toBeDefined();
  }
});

const first = { paginationOpts: { cursor: null, numItems: 1 } };
const userFunctions = [
  ["listEchoes", api.account.listEchoes],
  ["listWeapons", api.account.listWeapons],
  ["listResonators", api.account.listResonators],
] as const;
test.each(userFunctions)("%s rejects anonymous callers", async (_, fn) => {
  await expect(setup().query(fn, first)).rejects.toThrow("Unauthenticated");
});

test("pull history rejects anonymous callers", async () => {
  const t = setup();
  await expect(
    t.query(api.account.listPulls, { ...first, cardPoolType: 1 })
  ).rejects.toThrow("Unauthenticated");
  await expect(t.query(api.account.listCoverage)).rejects.toThrow(
    "Unauthenticated"
  );
});

test("each session pages only its own WOS records in write-key order", async () => {
  const t = setup();
  const alice = await asUser(t, "alice");
  const bob = await asUser(t, "bob");
  const echoes = [
    {
      instanceId: "187ea752-63e5-4fad-9cbc-4c7fefccd491",
      echoId: 100,
      equippedBy: null,
      substats: [],
    },
    { instanceId: "187ea752-63e5-4fad-9cbc-4c7fefccd492", echoId: 100 },
  ];
  const weapons = [
    { instanceId: "187ea752-63e5-4fad-9cbc-4c7fefccd493", weaponId: 23 },
    { instanceId: "187ea752-63e5-4fad-9cbc-4c7fefccd494", weaponId: 23 },
  ];
  const resonators = [{ resonatorId: 1 }, { resonatorId: 2 }];
  const users = [alice, bob];
  await Promise.all(
    users.map((user) =>
      user.run(async (ctx) => {
        const id = await requireUserId(ctx);
        await Promise.all(
          [1, 0].flatMap((index) => [
            ctx.db.insert("echoes", accountRow(id, echoes[index])),
            ctx.db.insert("weapons", accountRow(id, weapons[index])),
            ctx.db.insert("resonators", accountRow(id, resonators[index])),
          ])
        );
      })
    )
  );
  const inventories = [
    [api.account.listEchoes, echoes],
    [api.account.listWeapons, weapons],
    [api.account.listResonators, resonators],
  ] as const;
  const empty = await asUser(t, "empty");
  await Promise.all(
    inventories.map(async ([fn, rows]) => {
      expect((await empty.query(fn, first)).page).toEqual([]);
      await Promise.all(
        users.map(async (user) => {
          const page = await user.query(fn, first);
          expect(page.page).toStrictEqual([rows[0]]);
          expect(page.isDone).toBe(false);
          const next = await user.query(fn, {
            paginationOpts: { cursor: page.continueCursor, numItems: 2 },
          });
          expect(next.page).toStrictEqual([rows[1]]);
          expect(next.isDone).toBe(true);
        })
      );
    })
  );
});
