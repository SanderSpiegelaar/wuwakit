// @effect-diagnostics unstableApiUsage:off
import { RegistryContext } from "@effect/atom-react";
import { ConvexError } from "convex/values";
import { Effect } from "effect";
import { use, useEffect, useId, useRef, useState } from "react";
import { readLocal, saveLocalAccount, subscribe } from "@/account/local";
import { ActivePatch } from "@/game-data/status";
import { runtime } from "@/lib/runtime";
import { Solver } from "@/workers/solver-client";
import type { GameDataBundle } from "../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { ImportAnswer } from "../../../../../packages/shared-types/src/generated/ImportAnswer";
import type { ImportPlan } from "../../../../../packages/shared-types/src/generated/ImportPlan";
import type { ImportSource } from "../../../../../packages/shared-types/src/generated/ImportSource";
import { applicable, importParts } from "./plan";

interface Preview {
  account: string;
  answers: ImportAnswer[];
  base: ImportPlan;
  bundle: GameDataBundle;
  plan: ImportPlan;
  revision?: string;
}

type Parts = ReturnType<typeof importParts>;
export interface ServerAccount {
  apply: (part: Parts[number]) => Promise<number>;
  json: string | null;
}

export function useReview(source: ImportSource, server?: ServerAccount) {
  const json = server?.json;
  const [retry, setRetry] = useState<{
    parts: Parts;
    saved: number;
    paired: boolean;
  } | null>(null);
  const patch = use(ActivePatch);
  const registry = use(RegistryContext);
  const key = useId();
  const previous = useRef<{ revision?: string } | null>(null);
  const [preview, setPreview] = useState<Preview>();
  const [answers, setAnswers] = useState<ImportAnswer[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [finished, finish] = useState("");

  useEffect(
    () =>
      json === undefined
        ? subscribe(() => setRefresh((n) => n + 1))
        : undefined,
    [json]
  );

  useEffect(() => {
    if (!patch || finished || saving || retry || json === null) {
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    setError("");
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
        source,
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
      return { account, revision, base, plan, answers: kept, bundle };
    });
    runtime.runPromise(check, { signal: controller.signal }).then(
      (next) => {
        if (controller.signal.aborted) {
          return;
        }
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
        setBusy(false);
      },
      () => {
        if (!controller.signal.aborted) {
          setError(
            "Could not review this import. Check the records and item choices."
          );
          setBusy(false);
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
    saving,
    source,
  ]);

  function send(target: ServerAccount, parts: Parts, start: number) {
    setSaving(true);
    runtime.runFork(
      Effect.gen(function* () {
        let saved = start;
        for (const part of parts.slice(start)) {
          const outcome = yield* Effect.tryPromise({
            try: () => target.apply(part),
            catch: (cause) =>
              cause instanceof ConvexError &&
              cause.data?.code === "DEVICE_PAIRED",
          }).pipe(
            Effect.match({
              onFailure: (paired) => ({ paired }),
              onSuccess: () => null,
            })
          );
          if (outcome) {
            setRetry({ parts, saved, paired: outcome.paired });
            setSaving(false);
            return;
          }
          saved += 1;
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
        (parts) =>
          server && parts
            ? send(server, parts, 0)
            : finish("Saved in this browser."),
        () => {
          setNotice(
            "Could not save. Nothing was written. Review the account and try again."
          );
          setSaving(false);
        }
      );
  }

  return {
    preview,
    answers,
    setAnswers,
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
    cancel: () =>
      finish(
        retry
          ? `Stopped. Saved ${retry.saved} of ${retry.parts.length} parts.`
          : "Import cancelled. Nothing was written."
      ),
  };
}
