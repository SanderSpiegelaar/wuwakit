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

test("a slotless claim stays with every Echo leaving the owner across a part boundary", () => {
  const lockedEchoes = Array.from({ length: 495 }, () => ({
    ...echo,
    instanceId: crypto.randomUUID(),
    locked: true,
  }));
  const worn = Array.from({ length: 5 }, (_, i) => ({
    ...echo,
    instanceId: crypto.randomUUID(),
    equippedBy: 1,
    equippedSlot: i + 1,
  }));
  const stored = [...lockedEchoes, ...worn];
  const next = { ...echo, instanceId: crypto.randomUUID(), equippedBy: 1 };
  const after = {
    ...records,
    echoes: [
      ...lockedEchoes.map((item) => ({ ...item, locked: false })),
      ...worn.map(({ instanceId }) => ({
        ...echo,
        instanceId,
        equippedBy: null,
      })),
      next,
    ],
  };
  const changed = stored.map(({ instanceId }) => ({
    kind: "echo" as const,
    id: instanceId,
  }));
  const parts = importParts(
    {
      ...plan,
      source: { kind: "wos", json: JSON.stringify(after) },
      before: { ...records, echoes: stored },
      after,
      changed,
      matches: [
        ...changed.map((row) => ({
          kind: "matched" as const,
          row,
          target: row,
        })),
        { kind: "new", row: { kind: "echo", id: next.instanceId } },
      ],
    },
    after
  );
  expect(parts?.[0]?.echoes).toHaveLength(495);
  expect(parts?.[1]?.echoes).toHaveLength(6);
  expect(parts?.[1]?.reviewed).toEqual(expect.arrayContaining(worn));
});

test("an unchanged slotless Echo connects moves into and out of different slots", () => {
  const copy = () => ({ ...echo, instanceId: crypto.randomUUID() });
  const retained = Array.from({ length: 4 }, () => ({
    ...copy(),
    equippedBy: 1,
  }));
  const incoming = copy();
  const departing = { ...copy(), equippedBy: 1, equippedSlot: 1 };
  const others = Array.from({ length: 499 }, copy);
  const updated = [
    ...others.map((item) => ({ ...item, locked: true })),
    { ...incoming, equippedBy: 1, equippedSlot: 2 },
    { ...departing, equippedBy: null, equippedSlot: undefined },
  ];
  const after = { ...records, echoes: [...retained, ...updated] };
  const changed = updated.map(({ instanceId }) => ({
    kind: "echo" as const,
    id: instanceId,
  }));
  const parts = importParts(
    {
      ...plan,
      source: { kind: "wos", json: JSON.stringify(after) },
      before: {
        ...records,
        echoes: [...retained, ...others, incoming, departing],
      },
      after,
      changed,
      matches: changed.map((row) => ({ kind: "matched", row, target: row })),
    },
    after
  );
  expect(parts?.[0]?.echoes).toHaveLength(499);
  expect(parts?.[1]?.reviewed).toEqual([incoming, departing]);
});
