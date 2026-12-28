import type { ImportAnswer } from "../../../../../packages/shared-types/src/generated/ImportAnswer";
import type { ImportPlan } from "../../../../../packages/shared-types/src/generated/ImportPlan";
import type { WosDocument } from "../../../../../packages/shared-types/src/generated/WosDocument";

export function applicable(plan: ImportPlan, answers: ImportAnswer[]) {
  const questions = new Map(
    plan.matches.flatMap((match) =>
      match.kind === "unclear"
        ? [[match.row.id, match.candidates] as const]
        : []
    )
  );
  return answers.filter((answer) => {
    const candidates = questions.get(answer.row);
    return (
      candidates &&
      (answer.kind !== "same" || candidates.includes(answer.target))
    );
  });
}

export function sourceDocument({ source }: ImportPlan): WosDocument {
  return source.kind === "observations"
    ? source.records
    : JSON.parse(source.json);
}

export function records(document: WosDocument) {
  const items = new Map<string | number, Record<string, unknown>>();
  for (const item of [...document.echoes, ...document.weapons]) {
    items.set(item.instanceId, item);
  }
  for (const item of document.resonators) {
    items.set(item.resonatorId, item);
  }
  return items;
}

function changedRows(plan: ImportPlan) {
  const added = plan.matches.flatMap((match) =>
    match.kind === "new" ? [match.row] : []
  );
  return [...added, ...plan.changed];
}

type Inventory = Pick<WosDocument, "echoes" | "weapons" | "resonators">;
type Item = Inventory[keyof Inventory][number];
type Part = Inventory & { reviewed: Item[] };

function itemId(item: Item) {
  return "instanceId" in item ? item.instanceId : item.resonatorId;
}

function position(item: Item) {
  if ("equippedBy" in item && typeof item.equippedBy === "number") {
    if ("weaponId" in item) {
      return item.equippedBy;
    }
    if (item.equippedSlot !== undefined) {
      return `${item.equippedBy}:${item.equippedSlot}`;
    }
  }
}

function positions(items: Item[]) {
  const occupied = new Map<string | number | undefined, Item>();
  for (const item of items) {
    const place = position(item);
    if (place !== undefined) {
      occupied.set(place, item);
    }
  }
  return occupied;
}

// Even an unchanged slotless Echo uses capacity without occupying a numbered slot.
function ownerMoves(items: Item[], before: Map<string | number, Item>) {
  const moves = new Map<number, Set<Item>>();
  const slotless = new Set<number>();
  for (const row of before.values()) {
    if (
      "echoId" in row &&
      typeof row.equippedBy === "number" &&
      row.equippedSlot === undefined
    ) {
      slotless.add(row.equippedBy);
    }
  }
  for (const item of items) {
    for (const row of [item, before.get(itemId(item))]) {
      if (!(row && "echoId" in row) || typeof row.equippedBy !== "number") {
        continue;
      }
      const owner = row.equippedBy;
      if (row.equippedSlot === undefined) {
        slotless.add(owner);
      }
      const related = moves.get(owner) ?? new Set<Item>();
      moves.set(owner, related.add(item));
    }
  }
  return (row: Item, group: Set<Item>) => {
    if (
      "echoId" in row &&
      typeof row.equippedBy === "number" &&
      slotless.delete(row.equippedBy)
    ) {
      for (const move of moves.get(row.equippedBy) ?? []) {
        group.add(move);
      }
    }
  };
}

function* connectedMoves(plan: ImportPlan, result: WosDocument) {
  const ids = new Set(changedRows(plan).map((row) => row.id));
  const saved = [
    ...plan.before.echoes,
    ...plan.before.weapons,
    ...plan.before.resonators,
  ];
  const before = new Map(saved.map((item) => [itemId(item), item]));
  const occupied = positions(saved);
  const items = [
    ...result.echoes,
    ...result.weapons,
    ...result.resonators,
  ].filter((item) => ids.has(itemId(item)));
  const byId = new Map(items.map((item) => [itemId(item), item]));
  const includeOwnerMoves = ownerMoves(items, before);
  // Traverse moves in both directions so the order of the file cannot split a chain.
  const claimed = positions(items);
  const pending = new Set(items);
  for (const first of pending) {
    const group = new Set([first]);
    const reviewed = new Set<Item>();
    for (const item of group) {
      pending.delete(item);
      const old = before.get(itemId(item));
      includeOwnerMoves(item, group);
      const occupant = occupied.get(position(item));
      if (old) {
        includeOwnerMoves(old, group);
        reviewed.add(old);
        const replacement = claimed.get(position(old));
        if (replacement) {
          group.add(replacement);
        }
      }
      if (occupant) {
        reviewed.add(occupant);
        const move = byId.get(itemId(occupant));
        if (move) {
          group.add(move);
        }
      }
    }
    yield { group, reviewed };
  }
}

export function importParts(plan: ImportPlan, result: WosDocument) {
  const parts: Part[] = [];
  const limit = 500;
  let size = 0;
  let part: Part | undefined;
  for (const { group, reviewed } of connectedMoves(plan, result)) {
    if (group.size > limit) {
      return null;
    }
    if (!part || size + group.size > limit) {
      part = { echoes: [], weapons: [], resonators: [], reviewed: [] };
      parts.push(part);
      size = 0;
    }
    size += group.size;
    part.reviewed.push(...reviewed);
    for (const item of group) {
      if ("echoId" in item) {
        part.echoes.push(item);
      } else if ("weaponId" in item) {
        part.weapons.push(item);
      } else {
        part.resonators.push(item);
      }
    }
  }
  return parts;
}

export function changes(plan: ImportPlan) {
  const before = records(plan.before);
  const after = records(plan.after);
  return changedRows(plan).map(({ kind, id }) => {
    const old = before.get(id);
    const next = after.get(id);
    const fields = new Set([
      ...Object.keys(old ?? {}),
      ...Object.keys(next ?? {}),
    ]);
    fields.delete("instanceId");
    return {
      kind,
      id,
      item: next ?? old,
      added: !old,
      fields: [...fields].flatMap((field) =>
        JSON.stringify(old?.[field]) === JSON.stringify(next?.[field])
          ? []
          : [{ field, before: old?.[field], after: next?.[field] }]
      ),
    };
  });
}
