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

type Part = Pick<WosDocument, "echoes" | "weapons" | "resonators">;

export function importParts(plan: ImportPlan, result: WosDocument) {
  const ids = new Set(changedRows(plan).map((row) => row.id));
  const parts: Part[] = [];
  const items = [
    ...result.echoes,
    ...result.weapons,
    ...result.resonators,
  ].filter((item) =>
    ids.has("instanceId" in item ? item.instanceId : item.resonatorId)
  );
  // Same total limit across all three tables as convex/account.ts.
  const limit = 500;
  for (let start = 0; start < items.length; start += limit) {
    const part = items.slice(start, start + limit);
    parts.push({
      echoes: part.filter((item) => "echoId" in item),
      weapons: part.filter((item) => "weaponId" in item),
      resonators: part.filter((item) => "resonatorId" in item),
    });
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
