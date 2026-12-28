"use client";

import { Button } from "@workspace/ui/components/button";
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import { Select } from "@workspace/ui/components/select";
import { useQuery } from "convex/react";
import Link from "next/link";
import { use, useState } from "react";
import { AccountView, useAccount } from "@/account";
import { pityText } from "@/ai/pulls";
import { step } from "@/ai/upgrade";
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
import { StageDetails, useStages } from "../squads/cycles";
import { PullHistory } from "./pull-history";
import { useAdvice } from "./use-advice";
import type { Action } from "./use-diagnostic";
import { members, useDiagnostic } from "./use-diagnostic";
import { usePulls } from "./use-pulls";

const labels = {
  endgame: "Endgame advice",
  farming: "Weekly farming plan",
  cleanup: "Echo bag cleanup",
  pulls: "Pull advice",
};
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

function PullSummary({
  data,
  bundle,
}: {
  data: AccountDiagnostic;
  bundle: GameDataBundle;
}) {
  const names = (ids: number[]) =>
    ids
      .map(
        (id) =>
          bundle.entities.resonators.find((r) => r.id === id)?.entity.names
            .en ?? `Resonator ${id}`
      )
      .join(", ");
  return (
    <>
      {!data.confirmedBanners?.length && (
        <p className="my-4">No confirmed active banner is loaded.</p>
      )}
      {data.conveneState?.map((pool) => {
        const featured =
          data.confirmedBanners
            ?.filter((row) => row.cardPoolType === pool.cardPoolType)
            .flatMap((row) => row.featuredIds) ?? [];
        return (
          <div className="border-b py-4" key={pool.cardPoolType}>
            <h3 className="font-semibold">
              {
                bundle.convene.pools.find(
                  (p) => p.cardPoolType === pool.cardPoolType
                )?.name
              }{" "}
              · Pool {pool.cardPoolType}
            </h3>
            <p>{pityText(pool)}</p>
            {!!data.coverage.poolsWithGaps.includes(pool.cardPoolType) && (
              <p>History gap · Older pulls are missing.</p>
            )}
            {!pool.pityExact && (
              <p>History is incomplete. Pity is a lower bound.</p>
            )}
            {featured.length > 0 && <p>Featured now · {names(featured)}</p>}
          </div>
        );
      })}
    </>
  );
}

function useEndgame(bundle: GameDataBundle, patch: Patch) {
  const { records, loading } = useAccount();
  const [region, setRegion] = useState("");
  const [chosen, setChosen] = useState("");
  const [subject, setSubject] = useState("");
  const { servers } = bundle.convene;
  const server = servers.find((s) => s.serverId === region) ?? servers[0];
  const offset = (server?.utcOffsetMinutes ?? 0) * 60_000;
  const { stages, failed, loading: pending } = useStages(offset, patch.hash);
  const owned = bundle.entities.resonators.filter(
    (r) =>
      members.includes(r.id) &&
      records.resonators.some((row) => row.resonatorId === r.id)
  );
  const trio = owned.length === 3;
  const fallback = trio ? "team" : String(owned[0]?.id ?? "");
  const selected =
    (subject === "team" && trio) || owned.some((r) => String(r.id) === subject)
      ? subject
      : fallback;
  const id = chosen || stages.keys().next().value || "";
  const stage = stages.get(id);
  let reason = "";
  if (pending || loading) {
    reason = "Checking endgame cycles…";
  } else if (failed) {
    reason = "Could not load endgame cycles.";
  } else if (!stages.size) {
    reason = "Unavailable. No active endgame cycle is loaded.";
  } else if (!owned.length) {
    reason = "Add a build for Augusta, Mortefi or Verina.";
  }
  return {
    reason,
    servers,
    server,
    setRegion,
    stages,
    stage,
    id,
    setChosen,
    selected,
    setSubject,
    owned,
    trio,
    selection:
      stage && !reason
        ? {
            id,
            stage,
            offset,
            resonatorId: selected === "team" ? undefined : Number(selected),
          }
        : undefined,
  };
}

function StagePicker({ endgame }: { endgame: ReturnType<typeof useEndgame> }) {
  const { owned, trio, selected, setSubject, stages, id, setChosen } = endgame;
  return (
    <div className="space-y-3">
      <label className="block">
        Stage
        <Select
          className="truncate max-[360px]:px-2 max-[360px]:pr-9 max-[360px]:text-sm"
          onChange={(event) => setChosen(event.target.value)}
          value={stages.has(id) ? id : ""}
        >
          {!stages.has(id) && <option value="">Choose a stage</option>}
          {Array.from(stages, ([key, item]) => (
            <option key={key} value={key}>
              {item.label}
            </option>
          ))}
        </Select>
      </label>
      <label className="block">
        Review
        <Select
          onChange={(event) => setSubject(event.target.value)}
          value={selected}
        >
          {!!trio && <option value="team">Squad gear and moves</option>}
          {owned.map((r) => (
            <option key={r.id} value={r.id}>
              {r.entity.names.en} · Build only
            </option>
          ))}
        </Select>
      </label>
    </div>
  );
}

function Actions({
  running,
  action,
  setAction,
  endgame,
}: {
  running: boolean;
  action: Action;
  setAction: (action: Action) => void;
  endgame: ReturnType<typeof useEndgame>;
}) {
  return (
    <>
      <fieldset className="my-5" disabled={running}>
        <legend className="sr-only">Choose advice</legend>
        {(["farming", "cleanup", "pulls", "endgame"] as const).map((value) => (
          <label
            className="flex min-h-11 items-center gap-3 font-medium"
            key={value}
          >
            <input
              checked={value === action}
              className="accent-primary size-4"
              disabled={value === "endgame" && !!endgame.reason}
              name="action"
              onChange={() => setAction(value)}
              type="radio"
              value={value}
            />
            {labels[value]}
          </label>
        ))}
        {!!endgame.reason && (
          <p className="text-muted-foreground ml-7 text-sm">{endgame.reason}</p>
        )}
      </fieldset>
      {endgame.servers.length > 1 &&
        (action === "endgame" || !!endgame.stages.size) && (
          <label className="mb-3 block">
            Endgame server
            <Select
              onChange={(event) => endgame.setRegion(event.target.value)}
              value={endgame.server?.serverId}
            >
              {endgame.servers.map((server) => (
                <option key={server.serverId} value={server.serverId}>
                  {server.region}
                </option>
              ))}
            </Select>
          </label>
        )}
      {action === "endgame" && !endgame.reason && (
        <StagePicker endgame={endgame} />
      )}
    </>
  );
}

function Context({
  action,
  data,
  bundle,
  endgame,
  cost,
}: {
  action: Action;
  data?: AccountDiagnostic;
  bundle: GameDataBundle;
  endgame: ReturnType<typeof useEndgame>;
  cost?: string;
}) {
  return (
    <>
      {action === "pulls" ? (
        <>
          <p className="mt-3">
            Compare your targets with your roster, synced history and confirmed
            Resonator banners. Only pools with synced history are included.
          </p>
          {!!data && <PullSummary bundle={bundle} data={data} />}
        </>
      ) : (
        <>
          <p className="text-muted-foreground my-3">
            Only Augusta, Mortefi and Verina in one scenario. Damage hasn’t been
            checked against recorded hits.
          </p>
          {action === "endgame" && !!endgame.selection && (
            <>
              <h3 className="mt-5 font-semibold wrap-anywhere">
                {endgame.selection.stage.label}
              </h3>
              <p className="my-3">
                {endgame.selected === "team"
                  ? `Find gear for the trio without sharing items. Echo cost limit ${cost ?? "from settings"} per Resonator.`
                  : "Review one build without swaps. DPS uses the default scenario."}{" "}
                Stage buffs are not calculated.
              </p>
              <StageDetails stage={endgame.selection.stage} />
            </>
          )}
          {action === "farming" && (
            <p>
              Drop amounts and Waveplate costs are estimates. Unknown material
              balances count as none owned. Tacet Fields aren’t ranked.
            </p>
          )}
          {action === "cleanup" && (
            <p>
              Review only. Your bag may be incomplete. Unknown locks count as
              locked. Chances cover all remaining slots
              {!!cost && ` with a cost limit of ${cost}`}.
            </p>
          )}
        </>
      )}
    </>
  );
}

function Planner({
  patch,
  bundle,
  balances,
  action,
  setAction,
  history,
}: Props & {
  action: Action;
  setAction: (value: Action) => void;
  history?: string;
}) {
  const [targets, setTargets] = useState<number[]>([]);
  const pulls = usePulls(patch, bundle, history, targets);
  const [daily, setDaily] = useState("240");
  const endgame = useEndgame(bundle, patch);
  const calculation = useDiagnostic(
    patch,
    bundle,
    action,
    balances,
    quantity(daily, 1, 0xff_ff_ff_ff),
    action === "endgame" ? endgame.selection : undefined
  );
  const { cost } = calculation;
  const { data, message } = action === "pulls" ? pulls : calculation;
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
          <Actions
            action={action}
            endgame={endgame}
            running={running}
            setAction={setAction}
          />
          {action === "pulls" && (
            <fieldset disabled={running}>
              <legend className="font-semibold">Target Resonators</legend>
              <div className="max-h-44 overflow-y-auto">
                {bundle.entities.resonators.map(({ id, entity }) => (
                  <label className="flex min-h-11 items-center gap-3" key={id}>
                    <input
                      checked={targets.includes(id)}
                      className="accent-primary size-4"
                      onChange={(event) =>
                        setTargets(
                          event.target.checked
                            ? [...targets, id]
                            : targets.filter((t) => t !== id)
                        )
                      }
                      type="checkbox"
                    />
                    {entity.names.en ?? id}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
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
      <Context
        action={action}
        bundle={bundle}
        cost={cost}
        data={data}
        endgame={endgame}
      />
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
      {!!data && action !== "pulls" && action !== "endgame" && (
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

function SyncedPlanner({ patch }: { patch: Patch }) {
  const balances = useQuery(api.account.listMaterials, {});
  return <Ready balances={balances} patch={patch} />;
}

function PlannerSource({ patch }: { patch: Patch }) {
  const { source } = useAccount();
  return source === "synced" ? (
    <SyncedPlanner patch={patch} />
  ) : (
    <Ready balances={unknown} patch={patch} />
  );
}

function Ready({
  patch,
  balances,
}: {
  patch: Patch;
  balances: MaterialBalance[] | undefined;
}) {
  const [action, setAction] = useState<Action>("farming");
  const bundle = useBundle(patch);
  const { source } = useAccount();
  if (bundle === null) {
    return <p role="alert">Couldn’t read this patch.</p>;
  }
  if (!(bundle && balances)) {
    return <p role="status">Loading gear and materials…</p>;
  }
  const renderPlanner = (history?: string) => (
    <Planner
      action={action}
      balances={balances}
      bundle={bundle}
      history={history}
      patch={patch}
      setAction={setAction}
    />
  );
  if (action === "pulls" && source === "synced") {
    return (
      <PullHistory pools={bundle.convene.pools}>{renderPlanner}</PullHistory>
    );
  }
  return renderPlanner();
}

export default function PlannerPage() {
  const patch = use(ActivePatch);
  return (
    <>
      <h1 className="sr-only">Planner</h1>
      <AccountView>
        {!!patch && <PlannerSource key={patch.hash} patch={patch} />}
      </AccountView>
    </>
  );
}
