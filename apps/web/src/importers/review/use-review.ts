// @effect-diagnostics unstableApiUsage:off
import { RegistryContext } from "@effect/atom-react";
import { ConvexError } from "convex/values";
import { Effect } from "effect";
import { use, useEffect, useId, useRef, useState } from "react";
import { readLocal, saveLocalAccount, subscribe } from "@/account/local";
import { failure } from "@/app/(app)/app/import/use-conversion";
import { ActivePatch } from "@/game-data/status";
import { runtime } from "@/lib/runtime";
import { Solver } from "@/workers/solver-client";
import { overfillsOwner } from "../../../../../convex/wos";
import type { GameDataBundle } from "../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { ImportAnswer } from "../../../../../packages/shared-types/src/generated/ImportAnswer";
import type { ImportPlan } from "../../../../../packages/shared-types/src/generated/ImportPlan";
import type { ImportSource } from "../../../../../packages/shared-types/src/generated/ImportSource";
import { applicable, importParts, sourceDocument } from "./plan";

interface Preview {
  account: string;
  answers: ImportAnswer[];
  base: ImportPlan;
  bundle: GameDataBundle;
  hash: string;
  plan: ImportPlan;
  revision?: string;
}

type Parts = NonNullable<ReturnType<typeof importParts>>;
export interface SaveProgress {
  conflicted?: boolean;
  saved: number;
  total: number;
}
export interface ServerAccount {
  apply: (part: Parts[number]) => Promise<number>;
  conflict: () => void;
  json: string | null;
  report: (progress: SaveProgress) => void;
  userId: string;
}

export function useReview(
  source: ImportSource,
  progress?: SaveProgress,
  server?: ServerAccount
) {
  const json = server?.json;
  const [retry, setRetry] = useState<{
    parts: Parts;
    saved: number;
    paired: boolean;
  } | null>(null);
  const patch = use(ActivePatch);
  const registry = use(RegistryContext);
  const key = useId();
  const sending = useRef<AbortController | null>(null);
  useEffect(() => () => sending.current?.abort(), []);
  const previous = useRef<{ revision?: string } | null>(null);
  const [preview, setPreview] = useState<Preview>();
  const [answers, setAnswers] = useState<ImportAnswer[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<ImportPlan["errors"]>([]);
  const [notice, setNotice] = useState("");
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [finished, finish] = useState("");

  useEffect(
    () =>
      json === undefined
        ? subscribe(() => setRefresh((n) => n + 1))
        : undefined,
    [json]
  );

  const stale = !!patch && !!preview && preview.hash !== patch.hash;
  const staleRetry = !!retry && stale;
  const busy = checking || (stale && !error);

  useEffect(() => {
    if (staleRetry) {
      setRetry(null);
      setNotice("Game data changed. Check the updated review before saving.");
      return;
    }
    if (!patch || finished || saving || retry || json === null) {
      return;
    }
    const controller = new AbortController();
    setChecking(true);
    setError("");
    setIssues([]);
    const check = Effect.gen(function* () {
      const solver = yield* Solver;
      const revision = json ?? (yield* readLocal);
      const bundle = yield* solver.bundle(patch);
      const empty = {
        schemaVersion: bundle.requiredWosSchemaVersion,
        echoes: [],
        weapons: [],
        resonators: [],
      };
      // Rust refuses an import into an account from another patch, so move the account along.
      const account = JSON.stringify({
        ...(revision ? JSON.parse(revision) : empty),
        ...(json && { schemaVersion: bundle.requiredWosSchemaVersion }),
        patch: bundle.patch,
      });
      const { document } = yield* solver.solve(
        key,
        patch,
        { account, requested: [], request: null },
        registry
      );
      const seed: ImportPlan = {
        source:
          source.kind === "observations"
            ? { ...source, records: { ...source.records, patch: bundle.patch } }
            : source,
        before: document,
        after: document,
        matches: [],
        changed: [],
        skipped: [],
        unsupportedFields:
          source.kind === "observations" ? source.unsupportedFields : [],
        errors: [],
      };
      const review = (input: ImportPlan, choices: ImportAnswer[]) =>
        solver.solve(
          key,
          patch,
          {
            account,
            requested: [],
            request: { kind: "reviewImport", plan: input, answers: choices },
          },
          registry
        );
      const { result: base } = yield* review(seed, []);
      const kept = applicable(base, answers);
      const plan = kept.length ? (yield* review(base, kept)).result : base;
      // Rust can clear slotless owners during cleanup, so check the source too.
      if (
        json &&
        (overfillsOwner(plan.before.echoes, sourceDocument(plan).echoes) ||
          overfillsOwner(plan.before.echoes, plan.after.echoes))
      ) {
        return yield* Effect.fail(
          "A Resonator can equip up to five Echoes. Check the owners in your file and import again."
        );
      }
      return {
        account,
        revision,
        base,
        plan,
        answers: kept,
        bundle,
        hash: patch.hash,
      };
    });
    runtime
      .runPromise(
        check.pipe(
          Effect.match({
            onSuccess: (next) => ({ next }),
            onFailure: (cause) => ({
              error: failure(cause, "review this import"),
              issues:
                typeof cause !== "string" && Array.isArray(cause.cause)
                  ? cause.cause
                  : [],
            }),
          })
        ),
        { signal: controller.signal }
      )
      .then(
        (outcome) => {
          if (controller.signal.aborted) {
            return;
          }
          if ("error" in outcome) {
            setError(outcome.error);
            setIssues(outcome.issues);
            setChecking(false);
            return;
          }
          const { next } = outcome;
          if (
            (refresh || json) &&
            previous.current &&
            next.revision !== previous.current.revision
          ) {
            setNotice(
              `${json ? "Synced" : "Local"} account changed. Check the updated review before saving.`
            );
          }
          previous.current = { revision: next.revision };
          setPreview(next);
          if (next.answers.length !== answers.length) {
            setAnswers(next.answers);
          }
          setChecking(false);
        },
        () => {
          if (!controller.signal.aborted) {
            setError(
              "Could not review this import. Check the records and item choices."
            );
            setChecking(false);
          }
        }
      );
    return () => controller.abort();
  }, [
    answers,
    finished,
    json,
    key,
    patch,
    refresh,
    registry,
    retry,
    staleRetry,
    saving,
    source,
  ]);

  function send(target: ServerAccount, parts: Parts, start: number) {
    setSaving(true);
    const controller = new AbortController();
    sending.current = controller;
    const previousParts = (progress?.saved ?? 0) - start;
    const total = previousParts + parts.length;
    target.report({ saved: previousParts + start, total });
    runtime.runFork(
      Effect.gen(function* () {
        let saved = start;
        for (const part of parts.slice(start)) {
          if (controller.signal.aborted) {
            return;
          }
          const outcome = yield* Effect.tryPromise({
            try: () => target.apply(part),
            catch: (cause) => {
              const code = cause instanceof ConvexError && cause.data?.code;
              return {
                paired: code === "DEVICE_PAIRED",
                conflict: code === "CONFLICT",
              };
            },
          }).pipe(
            Effect.match({
              onFailure: (reason) => reason,
              onSuccess: () => null,
            })
          );
          if (outcome?.conflict) {
            target.conflict();
            return;
          }
          if (outcome) {
            setRetry({
              parts,
              saved,
              paired: outcome.paired,
            });
            setSaving(false);
            return;
          }
          saved += 1;
          target.report({ saved: previousParts + saved, total });
        }
        finish("Saved to account.");
      })
    );
  }

  function save() {
    if (!(preview && patch) || saving || busy || error) {
      return;
    }
    if (server && retry) {
      if (!retry.paired) {
        send(server, retry.parts, retry.saved);
      }
      return;
    }
    const { plan, revision } = preview;
    setSaving(true);
    const controller = new AbortController();
    sending.current = controller;
    runtime
      .runPromise(
        Effect.gen(function* () {
          const solver = yield* Solver;
          const { result } = yield* solver.solve(
            key,
            patch,
            {
              account: preview.account,
              requested: [],
              request: { kind: "applyImport", plan, answers: preview.answers },
            },
            registry
          );
          if (server) {
            return importParts(plan, result);
          }
          yield* saveLocalAccount(result, revision);
          return null;
        })
      )
      .then(
        (parts) => {
          if (controller.signal.aborted) {
            return;
          }
          if (!server) {
            finish("Saved in this browser.");
          } else if (parts) {
            send(server, parts, 0);
          } else {
            setNotice(
              "More than 500 gear changes are connected. Split these moves into smaller groups and review again."
            );
            setSaving(false);
          }
        },
        () => {
          setNotice("Could not save. Review the account and try again.");
          setSaving(false);
        }
      );
  }

  const status = progress
    ? `Saved ${progress.saved} of ${progress.total} parts.`
    : "";
  return {
    preview,
    status,
    issues,
    conflicted: !!server && progress?.conflicted,
    partial: !!server && !!progress?.saved,
    answers,
    setAnswers: (next: ImportAnswer[]) => {
      setChecking(true);
      setAnswers(next);
    },
    notice,
    error,
    saving,
    retry,
    busy:
      busy ||
      !patch ||
      (!!server && !retry && !error && preview?.revision !== json),
    finished,
    save,
    cancel: () => finish(status ? `Stopped. ${status}` : "Import cancelled."),
  };
}
