"use client";

import { Button } from "@workspace/ui/components/button";
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import { useQuery } from "convex/react";
import Link from "next/link";
import { use, useState } from "react";
import { AccountView, useAccount } from "@/account";
import { appRoutes } from "@/app/routes";
import type { Patch } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { useBundle } from "@/game-data/use-bundle";
import { api } from "../../../../../../../convex/_generated/api";
import type { AccountDiagnostic } from "../../../../../../../packages/shared-types/src/generated/AccountDiagnostic";
import type { GameDataBundle } from "../../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { MaterialBalance } from "../../../../../../../packages/shared-types/src/generated/MaterialBalance";
import { chanceText } from "../../echoes/build-chance";
import { Amount, quantity } from "../farming/controls";
import { step } from "../farming/results";
import { useAdvice } from "./use-advice";
import type { Action } from "./use-diagnostic";
import { useDiagnostic } from "./use-diagnostic";

const labels = { farming: "Weekly farming plan", cleanup: "Echo bag cleanup" };
const unknown: MaterialBalance[] = [];
interface Props {
  balances: MaterialBalance[];
  bundle: GameDataBundle;
  patch: Patch;
}

function lockStatus(locked?: boolean) {
  if (locked === undefined) {
    return "Lock unknown · treated as locked";
  }
  return locked ? "Locked" : "Review only";
}

function Summary({
  data,
  bundle,
}: {
  data: AccountDiagnostic;
  bundle: GameDataBundle;
}) {
  function name(id: number) {
    return (
      bundle.entities.resonators.find((r) => r.id === id)?.entity.names.en ??
      `Resonator ${id}`
    );
  }
  return (
    <ol className="divide-y">
      {data.budget?.schedule.map(({ day, action, waveplates }) => {
        const task = step(action, bundle);
        return (
          <li
            className="flex flex-wrap justify-between gap-2 py-4"
            key={JSON.stringify([day, action])}
          >
            <span>
              <strong>Day {day}</strong> ·{" "}
              {"resonatorId" in action ? `${name(action.resonatorId)} · ` : ""}
              {task}
            </span>
            <span className="text-muted-foreground">
              {waveplates} Waveplates
            </span>
          </li>
        );
      })}
      {data.topUnrolledEchoCandidates?.map(
        ({ instanceId, level, sonata, bestFit, locked, fullTuning }, i) => (
          <li className="py-4" key={instanceId}>
            <strong>
              Echo candidate {i + 1} ·{" "}
              {bundle.entities.sonatas.find((s) => s.id === sonata)?.entity
                .names.en ?? `Sonata ${sonata}`}{" "}
              +{level}
            </strong>
            <p>
              {!fullTuning.noBaseline && `${name(bestFit)} · `}
              {fullTuning.noBaseline
                ? "No comparison build"
                : `${chanceText(fullTuning.upgradeProbability)} ${fullTuning.estimated ? "estimated" : "exact"} chance`}
              {fullTuning.shortlistTruncated ? " · Limited search" : ""}
            </p>
            <p className="text-muted-foreground">
              {lockStatus(locked)} · {instanceId.slice(-8)}
            </p>
          </li>
        )
      )}
    </ol>
  );
}

function Planner({ patch, bundle, balances }: Props) {
  const [action, setAction] = useState<Action>("farming");
  const [daily, setDaily] = useState("240");
  const { data, message, cost } = useDiagnostic(
    patch,
    bundle,
    action,
    balances,
    quantity(daily, 1, 0xff_ff_ff_ff)
  );
  const { answer, outdated, provider, start, stop, running } = useAdvice(
    action,
    data,
    bundle
  );
  return (
    <PageGrid
      answer={
        <AnswerPanel>
          <h2>AI planner</h2>
          <p className="text-muted-foreground mt-3">
            Choose what to review. Your provider receives the data below only
            when you start.
          </p>
          <fieldset className="my-5" disabled={running}>
            <legend className="sr-only">Choose advice</legend>
            {(["farming", "cleanup"] as const).map((value) => (
              <label
                className="flex min-h-11 items-center gap-3 font-medium"
                key={value}
              >
                <input
                  checked={value === action}
                  className="accent-primary size-4"
                  name="action"
                  onChange={() => setAction(value)}
                  type="radio"
                  value={value}
                />
                {labels[value]}
              </label>
            ))}
          </fieldset>
          {action === "farming" && (
            <Amount
              label="Waveplates per day"
              max={0xff_ff_ff_ff}
              min={1}
              onChange={setDaily}
              value={daily}
            />
          )}
          <div className="my-5 text-sm wrap-anywhere">
            <p>{provider || "No provider set up."}</p>
            <Link
              className="underline underline-offset-4"
              href={appRoutes.provider}
            >
              {provider ? "Change provider" : "Set up a provider"}
            </Link>
          </div>
          {!!data && (
            <DetailRow className="mb-5 border-t" title="Preview account data">
              <pre className="max-h-64 overflow-auto font-mono text-xs wrap-anywhere whitespace-pre-wrap">
                {JSON.stringify(data)}
              </pre>
            </DetailRow>
          )}
          {running ? (
            <Button onClick={stop}>Stop</Button>
          ) : (
            <Button disabled={!(provider && data)} onClick={start}>
              Start
            </Button>
          )}
          <p className="text-muted-foreground mt-4 text-sm">
            Advice stays in this tab. Your provider may save requests or charge
            for them. No real provider has been tested yet.
          </p>
        </AnswerPanel>
      }
    >
      <h2>{labels[action]}</h2>
      <p className="text-muted-foreground my-3">
        Only Augusta, Mortefi and Verina in one scenario. Damage hasn’t been
        checked against recorded hits.
      </p>
      {action === "farming" ? (
        <p>
          Drop amounts and Waveplate costs are estimates. Unknown material
          balances count as none owned. Tacet Fields aren’t ranked.
        </p>
      ) : (
        <p>
          Review only. Your bag may be incomplete. Unknown locks count as
          locked. Chances cover all remaining slots
          {!!cost && ` with a cost limit of ${cost}`}.
        </p>
      )}
      <div className="mt-4 font-medium" role="status">
        {!!outdated && "Outdated advice hidden. Your inputs changed. "}
        {!!message && <p>{message}</p>} {answer?.status}
      </div>
      {!!answer && (
        <section
          aria-label="Provider advice"
          aria-live="polite"
          className="my-5 space-y-4 wrap-anywhere whitespace-pre-wrap"
        >
          {answer.sections.map((text, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: Completed sections only append and can repeat.
            <p className="first-line:font-semibold" key={i}>
              {text}
            </p>
          ))}
        </section>
      )}
      {!!data && (
        <>
          <h3 className="mt-6 border-b pb-3 font-semibold">
            {action === "farming" ? "Scheduled upgrades" : "Echoes to review"}
          </h3>
          {!!data.coverage.truncatedFields.length && (
            <p>Only part of the results fits in this request.</p>
          )}
          <Summary bundle={bundle} data={data} />
        </>
      )}
    </PageGrid>
  );
}

function Ready({ patch }: { patch: Patch }) {
  const bundle = useBundle(patch);
  const { source } = useAccount();
  const materials = useQuery(
    api.account.listMaterials,
    source === "synced" ? {} : "skip"
  );
  const balances = source === "synced" ? materials : unknown;
  if (bundle === null) {
    return <p role="alert">Couldn’t read this patch.</p>;
  }
  if (!(bundle && balances)) {
    return <p role="status">Loading gear and materials…</p>;
  }
  return <Planner balances={balances} bundle={bundle} patch={patch} />;
}

export default function PlannerPage() {
  const patch = use(ActivePatch);
  return (
    <>
      <h1 className="sr-only">Planner</h1>
      <AccountView>
        {!!patch && <Ready key={patch.hash} patch={patch} />}
      </AccountView>
    </>
  );
}
