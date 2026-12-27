"use client";

import { Button } from "@workspace/ui/components/button";
import type { GameDataBundle } from "../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { ImportAnswer } from "../../../../../packages/shared-types/src/generated/ImportAnswer";
import type { ImportPlan } from "../../../../../packages/shared-types/src/generated/ImportPlan";
import type { ImportSource } from "../../../../../packages/shared-types/src/generated/ImportSource";
import { describe, display, itemName, label, visible } from "./display";
import { changes, records } from "./plan";
import { useReview } from "./use-review";

function Questions({
  base,
  bundle,
  answers,
  choose,
}: {
  bundle: GameDataBundle | undefined;
  base: ImportPlan;
  answers: ImportAnswer[];
  choose: (answers: ImportAnswer[]) => void;
}) {
  const stored = records(base.before);
  const incoming = records(
    base.source.kind === "observations"
      ? base.source.records
      : JSON.parse(base.source.json)
  );
  return base.matches.map((match) => {
    if (match.kind !== "unclear") {
      return null;
    }
    const row = String(match.row.id);
    const answer = answers.find((item) => item.row === row);
    return (
      <label className="block space-y-2" key={row}>
        <span>
          Is this the same {match.row.kind}?{" "}
          {describe(incoming.get(row), bundle)}
        </span>
        <select
          className="bg-background block min-h-11 w-full rounded-md border p-2"
          onChange={(event) => {
            const target = event.target.value;
            const rest = answers.filter((item) => item.row !== row);
            if (target === "new") {
              rest.push({ kind: "new", row });
            } else if (target) {
              rest.push({ kind: "same", row, target });
            }
            choose(rest);
          }}
          value={answer?.kind === "same" ? answer.target : (answer?.kind ?? "")}
        >
          <option value="">Choose an item</option>
          {match.candidates.map((id) => (
            <option key={id} value={id}>
              Same item · {describe(stored.get(id), bundle)}
            </option>
          ))}
          <option value="new">New item</option>
        </select>
      </label>
    );
  });
}

function Changes({
  plan,
  bundle,
}: {
  plan: ImportPlan;
  bundle: GameDataBundle | undefined;
}) {
  const rows = changes(plan);
  const unresolved = plan.matches.filter((match) => match.kind === "unclear");
  let summary =
    rows.length > 0 ? `Items changing: ${rows.length}` : "No changes.";
  if (unresolved.length > 0) {
    summary = `Answer the remaining questions before saving (${unresolved.length}).`;
  }
  return (
    <>
      <p role="status">{summary}</p>
      {rows.map(({ kind, id, item, fields, added }) => (
        <section className="border-t py-3" key={id}>
          <h3 className="font-medium">
            {added ? "New" : "Updated"} {kind} · {itemName(item, bundle)}
          </h3>
          <ul>
            {fields
              .filter(({ field }) => visible(field))
              .map(({ field, before, after }) => (
                <li key={field}>
                  {label(field)} ·{" "}
                  {!added && <>{display(field, before, bundle)} to </>}
                  {display(field, after, bundle)}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </>
  );
}

// Outside the component, so a later render does not take the focus again.
function focus(node: HTMLElement | null) {
  node?.focus();
}

export function ImportReview({
  source,
  ambiguities = [],
}: {
  source: ImportSource;
  ambiguities?: string[];
}) {
  const review = useReview(source);
  const { preview, busy, saving, error, finished } = review;
  if (finished) {
    return (
      <p ref={focus} role="status" tabIndex={-1}>
        {finished}
      </p>
    );
  }
  const plan = preview?.plan;
  const ready =
    plan &&
    (plan.changed.length || plan.matches.some((m) => m.kind === "new")) &&
    !plan.matches.some((m) => m.kind === "unclear") &&
    !plan.errors.length;
  return (
    <section className="space-y-4 wrap-anywhere">
      <h2 className="text-xl font-semibold">Review import</h2>
      {!!review.notice && <p role="status">{review.notice}</p>}
      {ambiguities.length > 0 && (
        <p role="alert">Resolve before saving · {ambiguities.join(", ")}</p>
      )}
      {!!plan && plan.unsupportedFields.length > 0 && (
        <p>Unsupported fields skipped · {plan.unsupportedFields.join(", ")}</p>
      )}
      {!!preview && (
        <fieldset className="space-y-3" disabled={saving}>
          <legend className="sr-only">Item matches</legend>
          <Questions
            answers={review.answers}
            base={preview.base}
            bundle={preview.bundle}
            choose={review.setAnswers}
          />
        </fieldset>
      )}
      {!!error && <p role="alert">{error}</p>}
      {!!busy && <p role="status">Checking import…</p>}
      {!!plan && !(busy || error) && (
        <Changes bundle={preview?.bundle} plan={plan} />
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!ready || busy || saving || !!error || !!ambiguities.length}
          onClick={review.save}
        >
          {saving ? "Saving…" : "Save in this browser"}
        </Button>
        <Button disabled={saving} onClick={review.cancel} variant="outline">
          Cancel
        </Button>
      </div>
    </section>
  );
}
