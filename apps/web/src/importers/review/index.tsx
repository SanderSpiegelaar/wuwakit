"use client";

import { Button, buttonVariants } from "@workspace/ui/components/button";
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import {
  useMutation,
  useQuery,
  useQuery_experimental as useQueryResult,
} from "convex/react";
import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { useSyncedRecords } from "@/account";
import { PersonalView } from "@/app/(app)/account";
import { appRoutes } from "@/app/routes";
import { authClient } from "@/lib/auth-client";
import { api } from "../../../../../convex/_generated/api";
import type { GameDataBundle } from "../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { ImportAnswer } from "../../../../../packages/shared-types/src/generated/ImportAnswer";
import type { ImportMatch } from "../../../../../packages/shared-types/src/generated/ImportMatch";
import type { ImportPlan } from "../../../../../packages/shared-types/src/generated/ImportPlan";
import type { ImportSource } from "../../../../../packages/shared-types/src/generated/ImportSource";
import { describe, display, itemName, label, visible } from "./display";
import { changes, records, sourceDocument } from "./plan";
import type { SaveProgress, ServerAccount } from "./use-review";
import { useReview } from "./use-review";

function questionContent({
  base,
  match,
  bundle,
  choose,
  number,
  total,
  disabled,
}: {
  base: ImportPlan;
  match: Extract<ImportMatch, { kind: "unclear" }>;
  bundle: GameDataBundle;
  choose: (answer: ImportAnswer) => void;
  number: number;
  total: number;
  disabled: boolean;
}) {
  const row = String(match.row.id);
  const stored = records(base.before);
  const incoming = records(sourceDocument(base)).get(row);
  const single = match.candidates.length === 1;
  const yours = stored.get(match.candidates[0] ?? "");
  const fields = Object.keys(incoming ?? {}).filter(visible);
  const different = fields.filter(
    (field) =>
      JSON.stringify(yours?.[field]) !== JSON.stringify(incoming?.[field])
  );
  const choiceStyle =
    "flex w-full items-center justify-between gap-5 border-b py-5 text-left hover:text-primary min-[701px]:py-[26px] [&_svg]:shrink-0 [&_svg]:text-primary";
  return {
    panel: (
      <AnswerPanel key={row}>
        <p className="text-muted-foreground mb-5">
          Question {number} of {total}
        </p>
        <h1 ref={focus} tabIndex={-1}>
          Is this the same {itemName(incoming, bundle)}?
        </h1>
        {single && different.length > 0 ? (
          <dl className="grid gap-4">
            {different.map((field) => (
              <div
                className="grid grid-cols-[auto_1fr] gap-x-4 border-t pt-4"
                key={field}
              >
                <dt className="col-span-2 mb-2 font-semibold">
                  {label(field)}
                </dt>
                <dd className="text-muted-foreground col-span-2">
                  Yours · {display(field, yours?.[field], bundle)}
                </dd>
                <dd className="col-span-2">
                  Import · {display(field, incoming?.[field], bundle)}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>{describe(incoming, bundle)}</p>
        )}
        {single && (
          <DetailRow className="mt-4 border-t" title="Compare all details">
            <p>Yours · {describe(yours, bundle)}</p>
            <p>Import · {describe(incoming, bundle)}</p>
          </DetailRow>
        )}
      </AnswerPanel>
    ),
    choices: (
      <fieldset className="min-w-0" disabled={disabled}>
        <legend className="sr-only">Choose a match</legend>
        <Paged key={row} rows={match.candidates}>
          {(page, start) =>
            page.map((target, index) => (
              <button
                className={choiceStyle}
                key={target}
                onClick={() => choose({ kind: "same", row, target })}
                type="button"
              >
                <span>
                  <strong className="display-heading block text-2xl">
                    {single
                      ? "Yes, the same one"
                      : `Match copy ${start + index + 1}`}
                  </strong>
                  <span className="text-muted-foreground">
                    {single
                      ? `Update your saved ${match.row.kind}.`
                      : describe(stored.get(target), bundle)}
                  </span>
                </span>
                <ArrowRight aria-hidden size={20} />
              </button>
            ))
          }
        </Paged>
        <button
          className={choiceStyle}
          onClick={() => choose({ kind: "new", row })}
          type="button"
        >
          <span>
            <strong className="display-heading block text-2xl">
              No, another copy
            </strong>
            <span className="text-muted-foreground">
              Add it separately. Check who has each copy before saving.
            </span>
          </span>
          <ArrowRight aria-hidden size={20} />
        </button>
        <button
          className={choiceStyle}
          onClick={() => choose({ kind: "defer", row })}
          type="button"
        >
          <span>
            <strong className="display-heading block text-2xl">
              Not sure, decide later
            </strong>
            <span className="text-muted-foreground">
              Skip it for now. We’ll ask again at your next import.
            </span>
          </span>
          <ArrowRight aria-hidden size={20} />
        </button>
      </fieldset>
    ),
  };
}

function Paged<T>({
  rows,
  children,
}: {
  rows: T[];
  children: (page: T[], start: number) => ReactNode;
}) {
  const [offset, setOffset] = useState(0);
  const size = 50;
  const start = offset < rows.length ? offset : 0;
  const page = rows.slice(start, start + size);
  return (
    <>
      {rows.length > size && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={!start}
            onClick={() => setOffset(start - size)}
            variant="link"
          >
            Previous
          </Button>
          <span role="status">
            {start + 1} to {start + page.length} of {rows.length}
          </span>
          <Button
            disabled={start + size >= rows.length}
            onClick={() => setOffset(start + size)}
            variant="link"
          >
            Next
          </Button>
        </div>
      )}
      {children(page, start)}
    </>
  );
}

function ChangeList({
  rows,
  bundle,
  title,
}: {
  rows: ReturnType<typeof changes>;
  bundle: GameDataBundle;
  title: string;
}) {
  if (!rows.length) {
    return null;
  }
  return (
    <DetailRow title={title} value={rows.length}>
      <Paged rows={rows}>
        {(page) =>
          title === "Owner unknown"
            ? page.map(({ item }) => itemName(item, bundle)).join(", ")
            : page.map(({ kind, id, item, fields, added }) => (
                <section className="py-2" key={id}>
                  <h3 className="text-foreground font-medium">
                    {title} {kind} · {itemName(item, bundle)}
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
              ))
        }
      </Paged>
    </DetailRow>
  );
}

function Changes({
  plan,
  bundle,
}: {
  plan: ImportPlan;
  bundle: GameDataBundle;
}) {
  const rows = changes(plan);
  return (
    <>
      <h2 className="mb-5">Gear changes</h2>
      <div>
        <ChangeList
          bundle={bundle}
          rows={rows.filter((row) => !row.added)}
          title="Updated"
        />
        <ChangeList
          bundle={bundle}
          rows={rows.filter((row) => row.added)}
          title="New"
        />
        <ChangeList
          bundle={bundle}
          rows={rows.filter(
            ({ item, kind }) =>
              kind !== "resonator" && item?.equippedBy === undefined
          )}
          title="Owner unknown"
        />
      </div>
    </>
  );
}

// Outside the component, so a later render does not take the focus again.
function focus(node: HTMLElement | null) {
  node?.focus();
}

interface ReviewProps {
  ambiguities?: string[];
  details?: {
    destination: "local" | "synced";
    revision: string;
    close: () => void;
    invalid: (errors: ImportPlan["errors"]) => void;
  };
  progress?: SaveProgress;
  restart: () => void;
  source: ImportSource;
}

const desktopOnly = "Only your paired desktop can update your account.";
const pairedMessage = `${desktopOnly} You can save a separate import in this browser.`;

function AccountOption({ select }: { select: () => void }) {
  const state = useQueryResult({ query: api.devices.pairingState, args: {} });
  if (state.status !== "success") {
    return null;
  }
  return state.data.device ? (
    <p role="status">{pairedMessage}</p>
  ) : (
    <Button onClick={select} variant="outline">
      Review for account
    </Button>
  );
}

// Only confirmed counts survive navigation, never the imported gear.
function progressKey(userId: string) {
  return `wuwakit:import-progress:${userId}`;
}

export function PreviousImport() {
  const { data } = authClient.useSession();
  if (!data) {
    return null;
  }
  try {
    const message = sessionStorage.getItem(progressKey(data.user.id));
    return message ? (
      <p role="status">
        Previous account import · {message} Check your gear before importing
        again.
      </p>
    ) : null;
  } catch {
    return null;
  }
}

export function ImportReview(props: ReviewProps) {
  const { data } = authClient.useSession();
  const [account, setAccount] = useState(
    props.details?.destination === "synced" ? data?.session.id : undefined
  );
  const [conflicts, setConflicts] = useState(0);
  const [reported, setProgress] = useState<
    (SaveProgress & { userId: string }) | undefined
  >(undefined);
  const progress = reported?.userId === data?.user.id ? reported : undefined;
  if (!account) {
    return (
      <Review
        {...props}
        progress={progress}
        target={
          !props.details && data && process.env.NEXT_PUBLIC_CONVEX_URL ? (
            <PersonalView>
              <AccountOption select={() => setAccount(data.session.id)} />
            </PersonalView>
          ) : null
        }
      />
    );
  }
  if (account !== data?.session.id) {
    return (
      <AnswerPanel>
        <h1>Signed out</h1>
        {!!progress && (
          <p>
            Saved {progress.saved} of {progress.total} parts.
          </p>
        )}
        <p role="alert">
          If you started saving, only part of the import may have been saved.
          Sign in and check your gear before trying again.
        </p>
        <Button onClick={props.restart}>Import my gear</Button>
      </AnswerPanel>
    );
  }
  return (
    <PersonalView key={conflicts}>
      <AccountReview
        {...props}
        conflict={() => {
          setProgress((current) => current && { ...current, conflicted: true });
          setConflicts((count) => count + 1);
        }}
        local={() => {
          setAccount(undefined);
          if (!progress?.saved) {
            setProgress(undefined);
          }
        }}
        progress={progress}
        report={(next) => {
          setProgress({ ...next, userId: data.user.id });
          try {
            const key = progressKey(data.user.id);
            if (next.saved === next.total) {
              sessionStorage.removeItem(key);
            } else if (next.saved) {
              sessionStorage.setItem(
                key,
                `Saved ${next.saved} of ${next.total} parts.`
              );
            }
          } catch {
            // Storage can be disabled. Keep the live review usable.
          }
        }}
        userId={data.user.id}
      />
    </PersonalView>
  );
}

function AccountReview({
  userId,
  report,
  conflict,
  local,
  ...props
}: ReviewProps &
  Pick<ServerAccount, "userId" | "conflict" | "report"> & {
    local: () => void;
  }) {
  const state = useQuery(api.devices.pairingState) ?? null;
  const { records: inventory, loading } = useSyncedRecords();
  const apply = useMutation(api.account.applyImport);
  // A committed part can trigger pagination again. Keep the pending save mounted.
  return (
    <Review
      {...props}
      paired={!!state?.device}
      server={{
        userId,
        json: loading || !state ? null : JSON.stringify(inventory),
        apply,
        report,
        conflict,
      }}
      target={
        !props.details && (
          <Button onClick={local} variant="outline">
            Review for this browser
          </Button>
        )
      }
    />
  );
}

function saveLabel(saving: boolean, retry: boolean, server: boolean) {
  if (saving) {
    return "Saving…";
  }
  if (retry) {
    return "Retry save";
  }
  return server ? "Save to account" : "Save in this browser";
}

type ReviewState = ReturnType<typeof useReview>;

function canSave(plan: ImportPlan | undefined) {
  return (
    plan &&
    (plan.changed.length || plan.matches.some((m) => m.kind === "new")) &&
    !plan.matches.some((m) => m.kind === "unclear") &&
    !plan.errors.length
  );
}

function changeSummary(plan: ImportPlan, saved: boolean) {
  const count =
    plan.changed.length +
    plan.matches.filter((match) => match.kind === "new").length;
  return count
    ? `${count} ${count === 1 ? "item" : "items"} ${saved ? "changed" : "will change"}.`
    : "No changes.";
}

function Summary({
  review,
  blocked,
  server,
  saved,
}: {
  review: ReviewState;
  blocked: boolean;
  server: boolean;
  saved: boolean;
}) {
  const { preview, busy, saving, error, finished, retry } = review;
  const plan = preview?.plan;
  const ready = canSave(plan);
  return (
    <AnswerPanel>
      {!!saved && (
        <p className="mb-4 flex items-center gap-2">
          <Check aria-hidden size={20} />
          {server ? "My account" : "On this device"}
        </p>
      )}
      <h1
        key={saved ? "saved" : "review"}
        ref={saved ? undefined : focus}
        tabIndex={-1}
      >
        {saved ? "Import saved" : "Review import"}
      </h1>
      {!!saved && (
        <p ref={focus} role="status" tabIndex={-1}>
          {finished}
        </p>
      )}
      {busy && !saved && <p role="status">Checking import…</p>}
      {!!plan && (saved || !(busy || error)) && (
        <p className="text-muted-foreground" role="status">
          {changeSummary(plan, saved)}
        </p>
      )}
      {saved ? (
        <>
          {!server && (
            <p className="text-muted-foreground">
              Choose “Imported on this device” in Builds to see your gear.
            </p>
          )}
          <Link
            className={buttonVariants({ className: "mt-6 self-start" })}
            href={appRoutes.builds}
          >
            Open Builds <ArrowRight aria-hidden size={20} />
          </Link>
        </>
      ) : (
        <>
          <p className="text-muted-foreground">
            {server
              ? "Changes will be saved to your account."
              : "Gear stays in this browser, separate from your synced gear."}
          </p>

          <Button
            className="mt-6 self-start"
            disabled={blocked || !ready || busy || saving || !!error}
            onClick={review.save}
          >
            {saveLabel(saving, !!retry, !!server)}
          </Button>
        </>
      )}
    </AnswerPanel>
  );
}

function currentQuestion(review: ReviewState, disabled: boolean) {
  const { preview } = review;
  if (!preview || review.finished) {
    return;
  }
  const questions = preview.base.matches.filter(
    (match) => match.kind === "unclear"
  );
  const question = questions.find(
    (match) => !review.answers.some((answer) => answer.row === match.row.id)
  );
  return question
    ? questionContent({
        match: question,
        base: preview.base,
        bundle: preview.bundle,
        number: review.answers.length + 1,
        total: questions.length,
        disabled,
        choose: (answer) => review.setAnswers([...review.answers, answer]),
      })
    : undefined;
}

function Skipped({ preview }: { preview: ReviewState["preview"] }) {
  if (!preview?.plan.skipped.length) {
    return null;
  }
  const { plan, bundle } = preview;
  const incoming = records(sourceDocument(plan));
  return (
    <DetailRow title="Left for later" value={plan.skipped.length}>
      <p>
        These items and the moves that depend on them are not imported. Import
        the same gear again to decide.
      </p>
      <p>
        {plan.skipped
          .map(({ id }) => itemName(incoming.get(id), bundle))
          .join(", ")}
      </p>
    </DetailRow>
  );
}

function Unsupported({ plan }: { plan: ImportPlan | undefined }) {
  if (!plan?.unsupportedFields.length) {
    return null;
  }
  return (
    <DetailRow title="Fields left out" value={plan.unsupportedFields.length}>
      {plan.unsupportedFields.join(", ")}
    </DetailRow>
  );
}

function ReviewMessages({
  details,
  review,
  blocked,
  ambiguities,
}: {
  review: ReviewState;
  blocked: boolean;
  ambiguities: string[];
  details: boolean;
}) {
  const blockedMessage = details ? desktopOnly : pairedMessage;
  if (review.finished) {
    return null;
  }
  return (
    <>
      {!!review.status && (
        <p role="alert">
          {review.status}
          {!!review.conflicted &&
            " Your account changed. Check the updated review before saving."}
        </p>
      )}
      {!!review.notice && <p role="status">{review.notice}</p>}
      {ambiguities.length > 0 && (
        <p role="alert">Resolve before saving · {ambiguities.join(", ")}</p>
      )}
      {!!review.error && <p role="alert">{review.error}</p>}
      {!!blocked && <p role="alert">{blockedMessage}</p>}
    </>
  );
}

function reviewResult(
  details: ReviewProps["details"],
  review: ReviewState,
  restart: () => void,
  target: ReactNode
) {
  const { saving, busy, preview, finished } = review;
  const saved = finished.startsWith("Saved");
  if (
    details &&
    !saving &&
    !busy &&
    preview &&
    !saved &&
    preview.revision !== details.revision
  ) {
    return (
      <AnswerPanel>
        <h1>Gear changed</h1>
        <p role="alert">Open the latest details before editing.</p>
        <Button onClick={details.close}>Back to Builds</Button>
      </AnswerPanel>
    );
  }

  if (finished && !saved) {
    return (
      <AnswerPanel>
        <h1>Import stopped</h1>
        <p ref={focus} role="status" tabIndex={-1}>
          {finished}
        </p>
        {!!review.partial && target}
        <Button className="mt-6 self-start" onClick={restart}>
          Import my gear
        </Button>
      </AnswerPanel>
    );
  }
  if (details && saved) {
    return (
      <AnswerPanel>
        <h1 ref={focus} tabIndex={-1}>
          Details saved
        </h1>
        <p>{finished}</p>
        <Button onClick={details.close}>Back to Builds</Button>
      </AnswerPanel>
    );
  }
}

function useClearProgress(userId: string | undefined, review: ReviewState) {
  const { busy, saving, retry, error, preview } = review;
  const plan = preview?.plan;
  useEffect(() => {
    if (
      userId &&
      plan &&
      !busy &&
      !saving &&
      !retry &&
      !error &&
      !plan.changed.length &&
      !plan.skipped.length &&
      !plan.errors.length &&
      plan.matches.every((match) => match.kind === "matched")
    ) {
      try {
        sessionStorage.removeItem(progressKey(userId));
      } catch {
        // Storage can be disabled.
      }
    }
  }, [userId, plan, busy, saving, retry, error]);
}

function useInvalidDetails(
  details: ReviewProps["details"],
  issues: ReviewState["issues"]
) {
  useEffect(() => {
    if (details && issues.length) {
      details.invalid(issues);
    }
  }, [details, issues]);
  return !!details && issues.length > 0;
}

function Review({
  details,
  source,
  restart,
  progress,
  ambiguities = [],
  server,
  paired,
  target,
}: ReviewProps & {
  server?: ServerAccount;
  paired?: boolean;
  target?: ReactNode;
}) {
  const review = useReview(source, progress, server);
  const { preview, busy, saving, error, finished } = review;
  const { partial, retry } = review;
  const userId = server?.userId;
  useClearProgress(userId, review);
  const blocked = !!paired || !!retry?.paired;
  const saved = finished.startsWith("Saved");
  const locked = saving || !!retry || blocked;
  if (useInvalidDetails(details, review.issues)) {
    return null;
  }
  const result = reviewResult(details, review, restart, target);
  if (result) {
    return result;
  }
  const asking = error ? undefined : currentQuestion(review, locked || busy);
  const summary = (
    <Summary
      blocked={blocked || ambiguities.length > 0}
      review={review}
      saved={saved}
      server={!!server}
    />
  );
  const cancel = details ? (
    <Button disabled={saving} onClick={restart} variant="link">
      Back to details
    </Button>
  ) : (
    <Button disabled={saving} onClick={review.cancel} variant="link">
      Cancel
    </Button>
  );
  const showChanges = !asking && !!preview && (saved || !(busy || error));
  return (
    <PageGrid answer={asking?.panel ?? summary} className="wrap-anywhere">
      {asking?.choices}
      <ReviewMessages
        ambiguities={ambiguities}
        blocked={blocked}
        details={!!details}
        review={review}
      />
      {!!showChanges && <Changes bundle={preview.bundle} plan={preview.plan} />}
      {!!showChanges && <Skipped preview={preview} />}
      {!!preview && <Unsupported plan={preview.plan} />}
      <div className="mt-5 flex flex-wrap gap-2">
        {saved ? (
          <Button className="px-0" onClick={restart} variant="link">
            Import another file
          </Button>
        ) : (
          <>
            {review.answers.length > 0 && (
              <Button
                disabled={locked || busy}
                onClick={() => review.setAnswers(review.answers.slice(0, -1))}
                variant="link"
              >
                Back
              </Button>
            )}
            {!!target && (
              <fieldset className="contents" disabled={saving || partial}>
                {target}
              </fieldset>
            )}
            {cancel}
          </>
        )}
      </div>
    </PageGrid>
  );
}
