import { expect, test } from "vitest";
import type { ImportPlan } from "../../../../../packages/shared-types/src/generated/ImportPlan";
import { applicable, changes } from "./plan";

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
