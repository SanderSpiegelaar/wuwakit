// @effect-diagnostics unstableApiUsage:off
import { RegistryContext } from "@effect/atom-react";
import { Effect } from "effect";
import { use, useEffect, useId, useRef, useState } from "react";
import { readLocal, saveLocalAccount, subscribe } from "@/account/local";
import { readCache } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { runtime } from "@/lib/runtime";
import { Solver } from "@/workers/solver-client";
import type { GameDataBundle } from "../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { ImportAnswer } from "../../../../../packages/shared-types/src/generated/ImportAnswer";
import type { ImportPlan } from "../../../../../packages/shared-types/src/generated/ImportPlan";
import type { ImportSource } from "../../../../../packages/shared-types/src/generated/ImportSource";
import { applicable } from "./plan";

interface Preview {
  answers: ImportAnswer[];
  base: ImportPlan;
  bundle?: GameDataBundle;
  plan: ImportPlan;
  revision?: string;
}

export function useReview(source: ImportSource) {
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

  useEffect(() => subscribe(() => setRefresh((n) => n + 1)), []);

  useEffect(() => {
    if (!patch || finished || saving) {
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    setError("");
    const check = Effect.gen(function* () {
      const solver = yield* Solver;
      const revision = yield* readLocal;
      const account =
        revision ??
        JSON.stringify({
          schemaVersion: 1,
          patch: patch.version,
          echoes: [],
          weapons: [],
          resonators: [],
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
      const entries = yield* Effect.tryPromise(readCache);
      const bytes = entries.find(
        (entry) => entry.patch.hash === patch.hash
      )?.bytes;
      const bundle: GameDataBundle | undefined =
        bytes && JSON.parse(new TextDecoder().decode(bytes));
      return { revision, base, plan, answers: kept, bundle };
    });
    runtime.runPromise(check, { signal: controller.signal }).then(
      (next) => {
        if (controller.signal.aborted) {
          return;
        }
        if (
          refresh &&
          previous.current &&
          next.revision !== previous.current.revision
        ) {
          setNotice(
            "Local account changed. Check the updated review before saving."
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
  }, [answers, finished, key, patch, refresh, registry, saving, source]);

  function save() {
    if (!(preview && patch) || saving || busy || error) {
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
              account: revision ?? JSON.stringify(plan.before),
              requested: [],
              request: { kind: "applyImport", plan, answers: preview.answers },
            },
            registry
          );
          yield* saveLocalAccount(result, revision);
        })
      )
      .then(
        () => finish("Saved in this browser."),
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
    busy: busy || !patch,
    finished,
    save,
    cancel: () => finish("Import cancelled. Nothing was written."),
  };
}
