import { Button } from "@workspace/ui/components/button";
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import { Select } from "@workspace/ui/components/select";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { useAccount } from "@/account";
import { ImportReview } from "@/importers/review";
import { display } from "@/importers/review/display";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { ImportSource } from "../../../../../../packages/shared-types/src/generated/ImportSource";
import type { ValidationError } from "../../../../../../packages/shared-types/src/generated/ValidationError";
import { stat, substats } from "../echoes/display";
import type { Edits, Equipment } from "./details-data";
import {
  detailsDocument,
  echoRows,
  editField,
  forteKeys,
  fortes,
  mainStats,
} from "./details-data";
import { Picture, resonatorName } from "./swaps";

interface Props extends Equipment {
  bundle: GameDataBundle;
  bundleUrl?: string;
  close: () => void;
  original: string;
}

const grid = "grid gap-4 sm:grid-cols-2 text-foreground";
const states = [
  { value: "true", label: "Unlocked" },
  { value: "false", label: "Locked" },
];
const slotNumbers = [1, 2, 3, 4, 5];
function numbers(values: number[]) {
  return Array.from(new Set(values))
    .sort((a, b) => a - b)
    .map((n) => ({ label: String(n), value: String(n) }));
}

function echoStatus(item: Equipment["echoes"][number], edits: Edits) {
  if (!item.substats) {
    return "Substats missing";
  }
  const fields = ["level", "mainStat", "equippedSlot"] as const;
  const editable = fields.filter((field) => item[field] === undefined);
  if (!editable.length) {
    return;
  }
  const missing = editable.filter(
    (field) => !edits[`${item.instanceId}.${field}`]
  ).length;
  return missing ? `${missing} missing` : "Complete";
}

function reveal(node: HTMLSelectElement | null) {
  const section = node?.closest("details");
  if (section) {
    section.open = true;
  }
}

function focus(node: HTMLElement | null) {
  node?.focus();
}

export function Details(props: Props) {
  const { source, revision } = useAccount();
  const [edits, setEdits] = useState<Edits>({});
  const [review, setReview] = useState<ImportSource>();
  const { original } = props;
  const [issues, setIssues] = useState<ValidationError[]>([]);
  const [failures, setFailures] = useState(0);
  const changed = source === "local" && revision !== original;
  const { bundle, bundleUrl, resonator, weapon, echoes, close } = props;
  const { document, dirty, errors } = detailsDocument(bundle, props, edits);
  const id = resonator.resonatorId;
  const character = bundle.entities.resonators.find((r) => r.id === id);
  const name = resonatorName(bundle, id);
  const equipped = bundle.entities.weapons.find(
    (w) => w.id === weapon?.weaponId
  );

  function submit() {
    if (changed || !dirty) {
      return;
    }
    if (Object.keys(errors).length) {
      setFailures((n) => n + 1);
      return;
    }
    setFailures(0);
    setReview({ kind: "wos", json: JSON.stringify(document) });
  }

  function form() {
    const messages = failures ? { ...errors } : {};
    for (const { path, message } of issues) {
      const echo = document.echoes.findIndex((_, i) =>
        path.startsWith(`echoes[${i}].`)
      );
      const key = path
        .replace("resonators[0].", "")
        .replace("weapons[0].", "weapon.")
        .replace(`echoes[${echo}].`, `${document.echoes[echo]?.instanceId}.`)
        .replace("substats", "level")
        .replace("mainStat.value", "mainStat")
        .replace("mainStat.key", "mainStat");
      messages[key] = message;
    }
    function field(
      key: string,
      label: string,
      known: number | boolean | undefined,
      options: typeof states,
      placeholder = "Unknown"
    ) {
      const error = messages[key];
      return (
        <label className="grid min-w-0 content-start gap-1" key={key}>
          {label}
          <Select
            aria-describedby={error ? key : undefined}
            aria-invalid={!!error}
            name={key}
            onChange={(event) => {
              const { value } = event.currentTarget;
              setIssues([]);
              setFailures(0);
              setEdits(editField(bundle, echoes, edits, key, value));
            }}
            ref={error ? reveal : undefined}
            value={edits[key] || known?.toString() || ""}
          >
            {known === undefined && <option value="">{placeholder}</option>}
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
          {!!error && (
            <span className="text-warning" id={key}>
              {error}
            </span>
          )}
        </label>
      );
    }
    function progression(
      prefix: string,
      title: string,
      item: { level?: number; ascension?: number },
      rows: { level: number; ascension: number }[] = []
    ) {
      const level = Number(
        edits[`${prefix}level`] || (item.level ?? Number.NaN)
      );
      const stages = rows
        .filter((row) => Number.isNaN(level) || row.level === level)
        .map((row) => row.ascension);
      const current = edits[`${prefix}ascension`] || item.ascension?.toString();
      if (current) {
        stages.push(Number(current));
      }
      return (
        <>
          {field(
            `${prefix}level`,
            `${title} level`,
            item.level,
            numbers(rows.map((r) => r.level))
          )}
          {field(
            `${prefix}ascension`,
            `${title} ascension`,
            item.ascension,
            numbers(stages)
          )}
        </>
      );
    }
    const invalid = Object.keys(messages);
    function status(known: string, fields: [string, unknown][]) {
      const missing = fields.filter(
        ([key, value]) => value === undefined && !edits[key]
      ).length;
      return missing ? `${missing} missing` : known;
    }

    return (
      <form
        hidden={!!review}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <PageGrid
          answer={
            <AnswerPanel>
              <p className="mb-4 flex items-center gap-3">
                <Picture
                  bundleUrl={bundleUrl}
                  entity={character?.entity}
                  portrait
                />
                {name}
              </p>
              <h1 ref={focus} tabIndex={-1}>
                Complete the details
              </h1>
              <p className="text-muted-foreground">
                Add what your backup left out. Leave anything you’re unsure of
                unknown.
              </p>
              <p className="text-muted-foreground mt-3">
                Missing details may prevent a build comparison.
              </p>
              {!!changed && (
                <p role="alert">
                  Gear changed. Open the latest details before editing.
                </p>
              )}
              {!!invalid.length && (
                <p
                  className="mt-4"
                  key={failures}
                  ref={focus}
                  role="alert"
                  tabIndex={-1}
                >
                  Check the highlighted fields.{" "}
                  {invalid.map((key) => messages[key]).join(" ")}
                </p>
              )}
              <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
                <Button
                  className="max-[701px]:w-full"
                  disabled={!dirty || changed}
                  type="submit"
                >
                  Continue to review <ArrowRight aria-hidden size={20} />
                </Button>
                <Button
                  className="px-0"
                  onClick={close}
                  type="button"
                  variant="link"
                >
                  Back
                </Button>
              </div>
            </AnswerPanel>
          }
          className="mt-6"
        >
          <h2 className="mb-5">Optional details</h2>
          <DetailRow
            className="border-t"
            title="Resonator"
            value={status(name, [
              ["level", resonator.level],
              ["ascension", resonator.ascension],
              ["resonanceChain", resonator.resonanceChain],
            ])}
          >
            <div className={grid}>
              {progression("", "Resonator", resonator, character?.levels)}
              {field(
                "resonanceChain",
                "Resonance Chain",
                resonator.resonanceChain,
                numbers([0, 1, 2, 3, 4, 5, 6])
              )}
            </div>
          </DetailRow>
          <DetailRow
            title="Forte levels"
            value={forteKeys
              .map(
                (key) =>
                  edits[`forte.${key}`] || (resonator.forte?.[key] ?? "–")
              )
              .join(" / ")}
          >
            <div className={grid}>
              {forteKeys.map((key) => {
                const hits =
                  character?.hits.filter((hit) => hit.forte === key) ?? [];
                const length = hits.length
                  ? Math.min(...hits.map((h) => h.levels.length))
                  : 0;
                return field(
                  `forte.${key}`,
                  fortes[key],
                  resonator.forte?.[key],
                  numbers(Array.from({ length }, (_, i) => i + 1))
                );
              })}
            </div>
          </DetailRow>
          <DetailRow
            title="Stat nodes and Inherent Skills"
            value={status("Known", [
              ...Array.from({ length: 8 }, (_, i): [string, unknown] => [
                `minorNodes.${i}`,
                resonator.minorNodes?.[i],
              ]),
              ...[0, 1].map((i): [string, unknown] => [
                `inherentSkills.${i}`,
                resonator.inherentSkills?.[i],
              ]),
            ])}
          >
            <p className="mb-4">
              Complete each group or leave it unknown. Stat nodes follow the
              Forte columns from left to right, lower node first.
            </p>
            <div className={grid}>
              {character?.minorNodes.map((roll, i) =>
                field(
                  `minorNodes.${i}`,
                  `Stat node ${i + 1} · ${stat(roll)}`,
                  resonator.minorNodes?.[i],
                  states
                )
              )}
            </div>
            <div className={`${grid} mt-5 border-t pt-5`}>
              {[0, 1].map((i) =>
                field(
                  `inherentSkills.${i}`,
                  `Inherent Skill ${i + 1}`,
                  resonator.inherentSkills?.[i],
                  states
                )
              )}
            </div>
          </DetailRow>
          {!!weapon && (
            <DetailRow
              title="Weapon"
              value={status(display("weaponId", weapon.weaponId, bundle), [
                ["weapon.level", weapon.level],
                ["weapon.ascension", weapon.ascension],
                ["weapon.rank", weapon.rank],
              ])}
            >
              <div className={grid}>
                {progression("weapon.", "Weapon", weapon, equipped?.levels)}
                {field(
                  "weapon.rank",
                  "Weapon rank",
                  weapon.rank,
                  numbers(
                    equipped?.passiveValuesByRank.map((_, i) => i + 1) ?? []
                  )
                )}
              </div>
            </DetailRow>
          )}
          {echoes.map((item, index) => {
            const key = item.instanceId;
            const summary = echoStatus(item, edits);
            if (!summary) {
              return null;
            }
            const level = edits[`${key}.level`]
              ? Number(edits[`${key}.level`])
              : item.level;
            const slots = slotNumbers.filter(
              (slot) =>
                !echoes.some(
                  (other) =>
                    other !== item &&
                    (other.equippedSlot === slot ||
                      edits[`${other.instanceId}.equippedSlot`] ===
                        String(slot))
                )
            );
            const options = mainStats(bundle, item, level).map((roll) => ({
              value: roll.key,
              label: stat(roll),
            }));
            return (
              <DetailRow
                key={key}
                title={`${index + 1}. ${display("echoId", item.echoId, bundle)}`}
                value={summary}
              >
                {!item.substats && (
                  <p className="mb-4">
                    Substats missing. Fix them in your backup and import again.
                  </p>
                )}
                <p className="mb-4">
                  {display("sonataId", item.sonataId, bundle)} ·{" "}
                  {item.mainStat ? stat(item.mainStat) : "Unknown main stat"} ·{" "}
                  {substats(item.substats)}
                </p>
                <div className={grid}>
                  {item.level === undefined &&
                    field(
                      `${key}.level`,
                      "Echo level",
                      undefined,
                      numbers(echoRows(bundle, item).map((r) => r.level))
                    )}
                  {!item.mainStat &&
                    field(
                      `${key}.mainStat`,
                      "Main stat",
                      undefined,
                      options,
                      level === undefined ? "Choose level first" : "Unknown"
                    )}
                  {item.equippedSlot === undefined &&
                    field(
                      `${key}.equippedSlot`,
                      "Echo slot",
                      undefined,
                      numbers(slots)
                    )}
                </div>
              </DetailRow>
            );
          })}
        </PageGrid>
      </form>
    );
  }
  return (
    <>
      {form()}
      {!!review && (
        <ImportReview
          details={{
            destination: source,
            revision: original,
            close,
            invalid: (returned) => {
              setIssues(returned);
              setFailures((n) => n + 1);
              setReview(undefined);
            },
          }}
          restart={() => setReview(undefined)}
          source={review}
        />
      )}
    </>
  );
}
