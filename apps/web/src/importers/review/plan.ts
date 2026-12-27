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
      (answer.kind === "new" || candidates.includes(answer.target))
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

export function changes(plan: ImportPlan) {
  const before = records(plan.before);
  const after = records(plan.after);
  const added = plan.matches.flatMap((match) =>
    match.kind === "new" ? [match.row] : []
  );
  return [...added, ...plan.changed].map(({ kind, id }) => {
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
