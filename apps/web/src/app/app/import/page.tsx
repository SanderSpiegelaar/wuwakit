"use client";

import { Button } from "@workspace/ui/components/button";
import { DateTime, Effect } from "effect";
import dynamic from "next/dynamic";
import { use, useState } from "react";
import { AccountView, useAccount } from "@/account";
import type { Patch } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { useBundle } from "@/game-data/use-bundle";
import { ImportReview } from "@/importers/review";
import { display } from "@/importers/review/display";
import type { AccountExport } from "../../../../../../packages/shared-types/src/generated/AccountExport";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { ImportFormat } from "../../../../../../packages/shared-types/src/generated/ImportFormat";
import type { ImportSource } from "../../../../../../packages/shared-types/src/generated/ImportSource";
import { issues, useConversion } from "./use-conversion";

const Fixture =
  process.env.NEXT_PUBLIC_SOLVER_E2E === "1"
    ? dynamic(() => import("../../../../e2e/import-review-fixture"))
    : undefined;

interface DataProps {
  bundle: GameDataBundle;
  patch: Patch;
}

function Format({ name }: { name: string }) {
  return (
    <label>
      {name} format
      <select name="format">
        <option value="wos">WuWaKit (WOS)</option>
        <option value="wutheringTools">Wuthering Tools v11</option>
        <option value="tacetLab">Tacet Lab v7</option>
      </select>
    </label>
  );
}

const limit = 10 * 1024 * 1024;

function ImportJson({ bundle, patch }: DataProps) {
  const { run, solve, reset, result, error, busy } =
    useConversion<ImportSource>(patch);
  function review(data: FormData) {
    const file = data.get("file");
    const selected = file instanceof File && file.name ? file : undefined;
    const text = String(data.get("text"));
    const format = data.get("format") as ImportFormat;
    run(
      Effect.gen(function* () {
        if (selected && text) {
          return yield* Effect.fail(
            "Choose a file or paste JSON, one at a time."
          );
        }
        if (!(selected || text)) {
          return yield* Effect.fail("Choose a file or paste JSON.");
        }
        if ((selected ?? new Blob([text])).size > limit) {
          return yield* Effect.fail("JSON must be 10 MB or smaller.");
        }
        const json = selected
          ? yield* Effect.tryPromise({
              try: () => selected.text(),
              catch: () => "Could not read the file.",
            })
          : text;
        const account = JSON.stringify({
          schemaVersion: bundle.requiredWosSchemaVersion,
          patch: bundle.patch,
          echoes: [],
          weapons: [],
          resonators: [],
        });
        const { result: plan } = yield* solve(account, {
          kind: "import",
          format,
          json,
        });
        if (plan.errors.length) {
          return yield* Effect.fail(issues(plan.errors));
        }
        // External converters return observations. Native WOS keeps exact instance-ID matching.
        return plan.source;
      })
    );
  }
  return (
    <>
      <form
        onChange={reset}
        onReset={reset}
        onSubmit={(event) => {
          event.preventDefault();
          review(new FormData(event.currentTarget));
        }}
      >
        <fieldset className="grid gap-3" disabled={busy}>
          <legend>Choose a file or paste JSON (up to 10 MB)</legend>
          <Format name="Import" />
          <label>
            JSON file
            <input accept=".json,application/json" name="file" type="file" />
          </label>
          <label>
            Paste JSON
            <textarea name="text" spellCheck={false} />
          </label>
          <Button type="submit">
            {busy ? "Checking JSON…" : "Review JSON"}
          </Button>
          <Button type="reset" variant="outline">
            Clear input
          </Button>
        </fieldset>
      </form>
      {!!error && (
        <p className="whitespace-pre-wrap" role="alert">
          {error}
        </p>
      )}
      {!!result && <ImportReview source={result} />}
    </>
  );
}

function download(json: string, format: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([json], { type: "application/json" })
  );
  link.download = `wuwakit-${format}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function ExportJson({ bundle, patch }: DataProps) {
  const { records, loading } = useAccount();
  const { run, solve, reset, result, error, busy } = useConversion<
    AccountExport & { format: ImportFormat; records: typeof records }
  >(patch);
  function prepare(data: FormData) {
    const owner = Number(data.get("owner"));
    const kind = data.get("format") as ImportFormat;
    const account = JSON.stringify({
      schemaVersion: bundle.requiredWosSchemaVersion,
      patch: bundle.patch,
      echoes: owner
        ? records.echoes.filter((item) => item.equippedBy === owner)
        : records.echoes,
      weapons: owner
        ? records.weapons.filter((item) => item.equippedBy === owner)
        : records.weapons,
      resonators: owner
        ? records.resonators.filter((item) => item.resonatorId === owner)
        : records.resonators,
    });
    run(
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        const { result: output } = yield* solve(account, {
          kind: "export",
          format:
            kind === "tacetLab"
              ? {
                  kind,
                  exportedAt: DateTime.formatIso(now),
                  timestampMs: DateTime.toEpochMillis(now),
                }
              : { kind },
        });
        return { ...output, format: kind, records };
      })
    );
  }
  return (
    <>
      <form
        onChange={reset}
        onSubmit={(event) => {
          event.preventDefault();
          prepare(new FormData(event.currentTarget));
        }}
      >
        <fieldset className="grid gap-3" disabled={busy || loading}>
          <label>
            Export scope
            <select name="owner">
              <option value="">Entire account</option>
              {records.resonators.map(({ resonatorId }) => (
                <option key={resonatorId} value={resonatorId}>
                  {display("resonatorId", resonatorId, bundle)}
                </option>
              ))}
            </select>
          </label>
          <Format name="Export" />
          <Button type="submit">
            {busy ? "Preparing…" : "Prepare export"}
          </Button>
        </fieldset>
      </form>
      {!!error && (
        <p className="whitespace-pre-wrap" role="alert">
          {error}
        </p>
      )}
      {result?.records === records && (
        <div>
          {result.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
          {!!result.unsupportedFields.length && (
            <p>Not included · {result.unsupportedFields.join(", ")}</p>
          )}
          <Button onClick={() => download(result.json, result.format)}>
            Download JSON
          </Button>
        </div>
      )}
    </>
  );
}

export default function ImportPage() {
  const patch = use(ActivePatch);
  const bundle = useBundle(patch);
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Import</h1>
      {Fixture ? <Fixture /> : null}
      {patch && bundle ? (
        <div className="space-y-4" key={patch.hash}>
          <ImportJson bundle={bundle} patch={patch} />
          <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
            <summary>Export JSON</summary>
            {!!expanded && (
              <AccountView>
                <ExportJson bundle={bundle} patch={patch} />
              </AccountView>
            )}
          </details>
        </div>
      ) : (
        <p role="status">
          {patch === null || bundle === null
            ? "Load game data to import or export JSON."
            : "Loading game data…"}
        </p>
      )}
    </div>
  );
}
