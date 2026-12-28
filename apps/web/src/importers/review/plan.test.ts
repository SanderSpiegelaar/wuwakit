import { expect, test } from "vitest";
import type { ImportPlan } from "../../../../../packages/shared-types/src/generated/ImportPlan";
import { applicable, changes, importParts } from "./plan";

const echo = { instanceId: "stored", echoId: 3, locked: false };
const records = {
  schemaVersion: 1,
  patch: "test",
  echoes: [echo],
  weapons: [],
  resonators: [],
};
const plan: ImportPlan = {
  source: { kind: "observations", records, unsupportedFields: [] },
  before: {
    ...records,
    echoes: [{ ...echo, equippedBy: 1, equippedSlot: 2 }],
  },
  after: records,
  changed: [{ kind: "echo", id: "stored" }],
  errors: [],
  matches: [],
  skipped: [],
  unsupportedFields: [],
};

test("a displaced Echo shows both lost fields and leaves unchanged values out", () => {
  expect(changes(plan)).toMatchObject([
    {
      kind: "echo",
      id: "stored",
      added: false,
      fields: [
        { field: "equippedBy", before: 1, after: undefined },
        { field: "equippedSlot", before: 2, after: undefined },
      ],
    },
  ]);
});

test("rematching drops resolved rows and targets Rust no longer offers", () => {
  const matches = ["a", "b", "c"].map((id) => ({
    kind: "unclear" as const,
    row: { kind: "echo" as const, id },
    candidates: ["stored"],
  }));
  expect(
    applicable({ ...plan, matches }, [
      { kind: "same", row: "a", target: "gone" },
      { kind: "same", row: "b", target: "stored" },
      { kind: "new", row: "c" },
      { kind: "new", row: "resolved" },
    ])
  ).toEqual([
    { kind: "same", row: "b", target: "stored" },
    { kind: "new", row: "c" },
  ]);
});

function chain(length: number) {
  const weapons = Array.from({ length }, (_, i) => ({
    weaponId: 2,
    instanceId: String(i),
    equippedBy: i + 1,
  }));
  const after = {
    ...records,
    echoes: Array.from({ length: 499 }, (_, i) => ({
      ...echo,
      instanceId: `echo-${i}`,
    })),
    weapons: weapons.map((item, i) => ({
      ...item,
      equippedBy: i === 0 ? length : i,
    })),
  };
  return importParts(
    {
      ...plan,
      before: { ...records, echoes: [], weapons },
      after,
      changed: [
        ...after.echoes.map(({ instanceId }) => ({
          kind: "echo" as const,
          id: instanceId,
        })),
        ...weapons.map(({ instanceId }) => ({
          kind: "weapon" as const,
          id: instanceId,
        })),
      ],
    },
    after
  );
}

test("a swap or chain crossing the part boundary stays together with its reviewed owners", () => {
  const parts = chain(3);
  expect(parts?.[0]?.echoes).toHaveLength(499);
  expect(parts?.[0]?.weapons).toEqual([]);
  expect(parts?.[1]?.weapons).toHaveLength(3);
  expect(parts?.[1]?.reviewed).toHaveLength(3);
  expect(chain(500)?.[1]?.weapons).toHaveLength(500);
  expect(chain(501)).toBeNull();
});

test("an omitted Echo occupying the claimed slot is still reviewed", () => {
  const replacement = {
    ...echo,
    instanceId: "next",
    equippedBy: 1,
    equippedSlot: 2,
  };
  const after = { ...records, echoes: [replacement] };
  expect(
    importParts(
      { ...plan, after, changed: [{ kind: "echo", id: "next" }] },
      after
    )?.[0]?.reviewed
  ).toEqual(plan.before.echoes);
});
