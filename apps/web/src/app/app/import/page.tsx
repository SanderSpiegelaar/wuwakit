"use client";

import { Button, buttonVariants } from "@workspace/ui/components/button";
import { inputStyle } from "@workspace/ui/components/input";
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import { Select } from "@workspace/ui/components/select";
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
    ? dynamic(() => import("../../../../e2e/import-review-fixture"), {
        loading: () => null,
      })
    : undefined;

interface DataProps {
  bundle: GameDataBundle;
  patch: Patch;
}

function Format({ name }: { name: string }) {
  return (
    <label className="grid gap-2">
      {name} format
      <Select name="format">
        <option value="wos">WuWaKit (WOS)</option>
        <option value="wutheringTools">Wuthering Tools v11</option>
        <option value="tacetLab">Tacet Lab v7</option>
      </Select>
    </label>
  );
}

const limit = 10 * 1024 * 1024;

// Count the input containers before asking Rust to match individual records.
function recordCount(json: string, format: ImportFormat) {
  try {
    const input = JSON.parse(json);
    if (format === "wutheringTools") {
      const inventory = JSON.parse(input.data.inventory);
      const { characters } = JSON.parse(input.data.character);
      return (
        (inventory.echoes?.length ?? 0) +
        Object.values(characters).reduce<number>(
          (count, character) =>
            count +
            (character &&
            typeof character === "object" &&
            "weapon" in character &&
            character.weapon
              ? 2
              : 1),
          0
        )
      );
    }
    const roster = format === "tacetLab" ? input.characters : input.resonators;
    return [input.echoes, input.weapons, roster].reduce(
      (count, rows) => count + (Array.isArray(rows) ? rows.length : 0),
      0
    );
  } catch {
    // Let Rust report the malformed JSON with its original field path.
    return 0;
  }
}

const readImport = Effect.fnUntraced(function* (
  selected: File | undefined,
  text: string,
  format: ImportFormat
) {
  if (selected && text) {
    return yield* Effect.fail("Choose a file or paste JSON, one at a time.");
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
  if (recordCount(json, format) > 4000) {
    return yield* Effect.fail(
      "Import up to 4,000 records at a time. Split this backup into smaller files."
    );
  }
  return json;
});

function ImportJson({ bundle, patch }: DataProps) {
  const { run, solve, reset, result, error, busy } =
    useConversion<ImportSource>(patch);
  const [fixture, setFixture] = useState<ImportSource | null>(null);
  const [filename, setFilename] = useState("");
  const [pasted, setPasted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const source = fixture ?? result;
  if (source) {
    return (
      <ImportReview
        restart={() => {
          setFixture(null);
          setFilename("");
          setPasted(false);
          setExpanded(false);
          reset();
        }}
        source={source}
      />
    );
  }
  function review(data: FormData) {
    const file = data.get("file");
    const selected = file instanceof File && file.name ? file : undefined;
    const text = String(data.get("text"));
    const format = data.get("format") as ImportFormat;
    run(
      Effect.gen(function* () {
        const json = yield* readImport(selected, text, format);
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
    <PageGrid
      answer={
        <AnswerPanel>
          <h1>Import my gear</h1>
          <p className="text-muted-foreground">
            Choose a JSON backup from WuWaKit, Wuthering Tools or Tacet Lab.
            You’ll see what changes before you save.
          </p>
        </AnswerPanel>
      }
    >
      {Fixture ? <Fixture onSource={setFixture} /> : null}
      <form
        onChange={reset}
        onReset={() => {
          reset();
          setFilename("");
          setPasted(false);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          review(new FormData(event.currentTarget));
        }}
      >
        <fieldset className="min-w-0" disabled={busy}>
          <legend className="sr-only">Import JSON</legend>
          <div className="border-input mb-3 grid min-w-0 content-end justify-items-start gap-4 rounded-2xl border-[1.5px] border-dashed p-6 min-[701px]:min-h-[300px] min-[701px]:p-8">
            <strong>JSON file up to 10 MB</strong>
            <label
              className={buttonVariants({
                variant: filename || pasted ? "outline" : "default",
                className:
                  "relative focus-within:outline-2 focus-within:outline-offset-4",
              })}
            >
              {filename ? "Choose another file" : "Choose a file"}
              <input
                accept=".json,application/json"
                aria-label="JSON file"
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                name="file"
                onChange={(event) =>
                  setFilename(event.target.files?.[0]?.name ?? "")
                }
                type="file"
              />
            </label>
            {!!filename && <p className="min-w-0 wrap-anywhere">{filename}</p>}
            <p className="text-muted-foreground">
              WuWaKit reads your file in this browser. Without sign-in, your
              imported gear stays here on this device.
            </p>
          </div>
          <DetailRow title="Paste JSON text instead">
            <label>
              Paste JSON
              <textarea
                className={`${inputStyle} mt-2 min-h-36 py-3`}
                name="text"
                onChange={(event) => setPasted(!!event.target.value)}
                spellCheck={false}
              />
            </label>
          </DetailRow>
          <div className="my-4">
            <Format name="Import" />
          </div>
          {!!error && <JsonError error={error} />}
          {(!!filename || pasted || !!busy) && (
            <div className="flex flex-wrap gap-2 pb-5">
              <Button type="submit">
                {busy ? "Checking JSON…" : "Review gear"}
              </Button>
              <Button type="reset" variant="outline">
                Clear input
              </Button>
            </div>
          )}
        </fieldset>
      </form>
      <DetailRow
        className="border-t"
        onToggle={(event) => setExpanded(event.currentTarget.open)}
        title="Export JSON"
      >
        {!!expanded && (
          <AccountView>
            <ExportJson bundle={bundle} patch={patch} />
          </AccountView>
        )}
      </DetailRow>
    </PageGrid>
  );
}

function JsonError({ error }: { error: string }) {
  return (
    <div className="mb-4 wrap-anywhere" role="alert">
      {error.includes(" · ") ? (
        <>
          <p>
            We couldn’t read this backup. Check the format and make sure the
            JSON is complete.
          </p>
          <DetailRow title="Error details">
            <p className="whitespace-pre-wrap">{error}</p>
          </DetailRow>
        </>
      ) : (
        error
      )}
    </div>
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
            <Select name="owner">
              <option value="">Entire account</option>
              {records.resonators.map(({ resonatorId }) => (
                <option key={resonatorId} value={resonatorId}>
                  {display("resonatorId", resonatorId, bundle)}
                </option>
              ))}
            </Select>
          </label>
          <Format name="Export" />
          <Button type="submit" variant="outline">
            {busy ? "Preparing…" : "Prepare export"}
          </Button>
        </fieldset>
      </form>
      {!!error && <JsonError error={error} />}
      {result?.records === records && (
        <div className="mt-4 grid gap-3 wrap-anywhere">
          {result.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
          {!!result.unsupportedFields.length && (
            <p>Not included · {result.unsupportedFields.join(", ")}</p>
          )}
          <Button
            onClick={() => download(result.json, result.format)}
            variant="outline"
          >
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
  if (patch && bundle) {
    return <ImportJson bundle={bundle} key={patch.hash} patch={patch} />;
  }
  return (
    <AnswerPanel>
      <h1>Import my gear</h1>
      <p role="status">
        {patch === null || bundle === null
          ? "Load game data to import or export JSON."
          : "Loading game data…"}
      </p>
    </AnswerPanel>
  );
}
