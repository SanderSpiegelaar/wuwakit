// @effect-diagnostics unstableApiUsage:off
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Button } from "@workspace/ui/components/button";
import { Effect } from "effect";
import Link from "next/link";
import { use, useEffect, useId, useMemo, useState } from "react";
import { useAccount } from "@/account";
import { details, resonatorName } from "@/app/(app)/builds/swaps";
import { appRoutes } from "@/app/routes";
import type { Patch } from "@/game-data/cache";
import { runtime } from "@/lib/runtime";
import { progress, Solver } from "@/workers/solver-client";
import type { GameDataBundle } from "../../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { MultiTeamResult } from "../../../../../../../packages/shared-types/src/generated/MultiTeamResult";
import type { SquadDiagnostic } from "../../../../../../../packages/shared-types/src/generated/SquadDiagnostic";
import type { SquadRequest } from "../../../../../../../packages/shared-types/src/generated/SquadRequest";
import { savedCost } from "../../echo-cost";
import type { Stage } from "./cycles";
import type { Squad } from "./plan";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});

function sameTeam(ids: number[], members: number[]) {
  return (
    ids.length === members.length && ids.every((id) => members.includes(id))
  );
}

interface Entry {
  index: number;
  members: number[];
  request: SquadRequest;
}

function prepare(
  bundle: GameDataBundle,
  squads: Squad[],
  stages: Map<string, Stage>,
  costLimit: number
) {
  const entries: Entry[] = [];
  const notes: string[] = [];
  for (const [index, squad] of squads.entries()) {
    const { members, weight } = squad;
    if (!members.length) {
      continue;
    }
    const scenario = bundle.scenarios.find(
      (s) => s.resonatorIds.length === 3 && sameTeam(s.resonatorIds, members)
    );
    if (!scenario) {
      notes.push(
        `Squad ${index + 1} isn’t supported yet. You can still plan it.`
      );
      continue;
    }
    const enemy = stages.get(squad.stage)?.enemy;
    const missing = bundle.entities.resonators.some(
      (r) =>
        members.includes(r.id) && enemy?.resistances?.[r.element] === undefined
    );
    if (squad.stage && (!enemy?.enemyLevel || missing)) {
      notes.push(
        `Squad ${index + 1} needs more enemy details. Choose another stage or select No stage.`
      );
      continue;
    }
    const stage =
      enemy?.enemyLevel && enemy.resistances
        ? {
            id: squad.stage,
            level: enemy.enemyLevel,
            resistancesPct: enemy.resistances,
            enemyBaseDef: enemy.enemyBaseDef,
          }
        : null;
    entries.push({
      index,
      members,
      request: {
        scenario: scenario.id,
        weight,
        stage,
        overrides: members.map((resonatorId) => ({
          resonatorId,
          costLimit,
          energyRegenFloorPct: null,
          critRateFloorPct: null,
          include: [],
          exclude: [],
        })),
      },
    });
  }
  return { entries, notes };
}

function Limits({ size }: { size: number }) {
  return (
    <p className="text-muted-foreground text-sm">
      Up to {size} builds per weapon. The search can miss better combinations.
    </p>
  );
}

function SquadResult({
  bundle,
  entry,
  row,
}: {
  bundle: GameDataBundle;
  entry: Entry;
  row: SquadDiagnostic;
}) {
  const { records } = useAccount();
  function owner(id?: number | null) {
    if (id === undefined) {
      return "Unknown";
    }
    return id === null ? "Unequipped" : resonatorName(bundle, id);
  }
  return (
    <section className="space-y-3">
      <h3 className="display-heading text-2xl">
        Squad {entry.index + 1} · {row.team.map(owner).join(", ")}
      </h3>
      <p className="text-muted-foreground">
        Scenario · {entry.request.scenario}{" "}
        {!!row.stageBuffsNotCalculated && "· Stage buffs excluded"}
      </p>
      <dl className="[&_dt]:text-muted-foreground flex flex-wrap gap-x-7 gap-y-2 border-y py-4 tabular-nums [&_dd]:text-xl [&_dd]:font-medium">
        <div>
          <dt>Current DPS</dt>
          <dd>
            {row.currentDps === null
              ? "Unknown"
              : number.format(row.currentDps)}
          </dd>
        </div>
        <div>
          <dt>Proposed DPS</dt>
          <dd>{number.format(row.optimalConflictFreeDps)}</dd>
        </div>
        <div>
          <dt>Change</dt>
          <dd>
            {row.dpsGainPct === null
              ? "Unknown"
              : `${signed.format(row.dpsGainPct)}%`}
          </dd>
        </div>
      </dl>
      <h4 className="font-medium">Current bottlenecks</h4>
      {row.currentDps === null && (
        <p>Current gear is incomplete. Some checks are unavailable.</p>
      )}
      {!row.bottlenecks.length && row.currentDps !== null && <p>None found.</p>}
      {row.bottlenecks.map((issue) => {
        const key = issue.issue + issue.resonator;
        if (issue.issue === "ER_SHORTFALL") {
          return (
            <p key={key}>
              {owner(issue.resonator)} has {number.format(issue.current)}%
              Energy Regen and needs {number.format(issue.target)}%.
            </p>
          );
        }
        const weapon = records.weapons.find(
          (w) => w.instanceId === issue.instanceId
        );
        return (
          <p key={key}>
            {owner(issue.resonator)} with{" "}
            {weapon ? details(bundle, weapon) : "an unknown weapon"} ·{" "}
            {signed.format(issue.deltaPct)}% squad DPS
          </p>
        );
      })}
      <h4 className="font-medium">Moves to make in game</h4>
      {!row.recommendedSwaps.length && <p>Keep your current gear.</p>}
      <ul className="divide-y">
        {row.recommendedSwaps.map((move) => {
          const item = (
            move.itemKind === "echo" ? records.echoes : records.weapons
          ).find((i) => i.instanceId === move.instanceId);
          return (
            <li className="py-3 first:pt-0" key={move.instanceId}>
              <p className="font-medium">
                {owner(move.from)}
                {item && "equippedSlot" in item && item.equippedSlot
                  ? ` · Slot ${item.equippedSlot}`
                  : ""}{" "}
                <span aria-hidden>→</span>
                <span className="sr-only">to</span> {owner(move.to)}
                {move.toSlot ? ` · Slot ${move.toSlot}` : ""}
              </p>
              <p className="text-muted-foreground mt-1 text-sm">
                {item ? details(bundle, item) : "Unknown item"}
              </p>
            </li>
          );
        })}
      </ul>
      <Limits size={row.searchLimits.shortlistSize} />
    </section>
  );
}

function Result({
  bundle,
  result,
  entries,
}: {
  bundle: GameDataBundle;
  result: MultiTeamResult;
  entries: Entry[];
}) {
  if (result.outcome === "infeasible") {
    const entry = entries.find((e) => sameTeam(e.members, result.team));
    return (
      <p role="status">
        Squad {entry && entry.index + 1} · Impossible with the available gear
        and requirements.
      </p>
    );
  }
  if (result.outcome === "nothingFoundWithinShortlist") {
    return (
      <>
        <p role="status">None found within the shortlist.</p>
        <Limits size={result.searchLimits.shortlistSize} />
      </>
    );
  }
  return (
    <>
      {result.squads.length > 1 && (
        <p>Weighted total · {number.format(result.weightedDps)} DPS</p>
      )}
      {entries.map((entry) => {
        const row = result.squads.find((s) => sameTeam(s.team, entry.members));
        return (
          row && (
            <SquadResult
              bundle={bundle}
              entry={entry}
              key={entry.index}
              row={row}
            />
          )
        );
      })}
    </>
  );
}

function useTeamSearch(
  patch: Patch,
  account: string,
  entries: Entry[],
  enabled: boolean
) {
  const registry = use(RegistryContext);
  const key = useId();
  const completed = useAtomValue(progress(key));
  const plan = JSON.stringify(entries);
  const [run, start] = useState<{
    plan: string;
    entries: Entry[];
    account: string;
  }>();
  const active = useMemo(() => {
    if (!(enabled && run) || run.plan !== plan) {
      return;
    }
    return {
      account,
      requested: run.entries.flatMap((e) => e.members),
      request: {
        kind: "teamSearch" as const,
        squads: run.entries.map((e) => e.request),
      },
    };
  }, [enabled, run, plan, account]);
  const [answer, setAnswer] = useState<{
    input: typeof active;
    result: MultiTeamResult | null;
  }>();
  const [stopped, setStopped] = useState<typeof active>();
  useEffect(() => {
    if (!active) {
      return;
    }
    const controller = new AbortController();
    function finish(result: MultiTeamResult | null) {
      if (!controller.signal.aborted) {
        setAnswer({ input: active, result });
      }
    }
    runtime
      .runPromise(
        Effect.flatMap(Solver, (solver) =>
          solver.solve(key, patch, active, registry)
        ),
        { signal: controller.signal }
      )
      .then(
        (value) => finish(value.result),
        () => finish(null)
      );
    return () => controller.abort();
  }, [active, patch, key, registry]);
  const current =
    active && answer && answer.input === active ? answer : undefined;
  function stop() {
    setStopped(active);
    runtime.runSync(Effect.map(Solver, (solver) => solver.stopTeamSearch(key)));
  }
  return {
    start: () => start({ plan, entries, account }),
    stop,
    completed,
    stopped: !!active && stopped === active,
    running: !!active && !current,
    outdated: !!run && !current && (!active || run.account !== account),
    current,
  };
}

export function TeamGear({
  bundle,
  patch,
  squads,
  stages,
}: {
  bundle: GameDataBundle;
  patch: Patch;
  squads: Squad[];
  stages: Map<string, Stage>;
}) {
  const { records, gaps, revision, loading } = useAccount();
  const [cost] = useState(savedCost);
  const account = useMemo(
    () =>
      revision ??
      JSON.stringify({
        schemaVersion: bundle.requiredWosSchemaVersion,
        patch: bundle.patch,
        ...records,
      }),
    [bundle, records, revision]
  );
  const { entries, notes } = prepare(bundle, squads, stages, Number(cost));
  const missing = new Set(gaps.map((g) => g.record.id));
  const members = squads.flatMap((s) => s.members);
  const check = members.filter(
    (id) =>
      missing.has(id) ||
      records.weapons.some(
        (w) => w.equippedBy === id && missing.has(w.instanceId)
      ) ||
      records.echoes.some(
        (e) =>
          e.equippedBy === id &&
          (missing.has(e.instanceId) || e.equippedSlot === undefined)
      )
  );
  const ready =
    entries.length > 0 &&
    !loading &&
    entries.every((e) => e.members.every((id) => !missing.has(id)));
  const search = useTeamSearch(patch, account, entries, ready);
  return (
    <section className="mb-7 space-y-4 border-b pb-6 [overflow-wrap:anywhere]">
      <h2>Squad gear</h2>
      {!entries.length && (
        <p>
          Put Augusta, Mortefi and Verina together to find gear for all three.
          Only this trio is supported.
        </p>
      )}
      {notes.map((note) => (
        <p className="text-muted-foreground" key={note}>
          {note}
        </p>
      ))}
      {check.map((id) => (
        <Link
          className="text-primary block underline"
          href={`${appRoutes.builds}?resonator=${id}`}
          key={id}
        >
          Check details for {resonatorName(bundle, id)}
        </Link>
      ))}
      {!!search.outdated && (
        <p role="status">Outdated · Gear or squad settings changed.</p>
      )}
      {!!ready && (
        <>
          <p className="text-muted-foreground">
            Each weapon and Echo goes to one member at most. Echo cost limit{" "}
            {cost} per Resonator. Damage estimates haven’t been checked against
            recorded hits.
          </p>
          {search.running ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                disabled={search.stopped}
                onClick={search.stop}
                variant="outline"
              >
                Stop search
              </Button>
              <p role="status">
                {search.stopped ? "Stopping…" : "Searching…"}{" "}
                {search.completed !== null &&
                  `${number.format(search.completed)} checked`}
              </p>
            </div>
          ) : (
            <Button onClick={search.start}>
              {search.current ? "Search again" : "Find squad gear"}
            </Button>
          )}
        </>
      )}
      {!!search.current && (
        <>
          <p className={search.stopped ? "" : "sr-only"} role="status">
            {search.stopped ? "Stopped early." : "Search finished."}
          </p>
          {search.current.result ? (
            <Result
              bundle={bundle}
              entries={entries}
              result={search.current.result}
            />
          ) : (
            <p role="alert">
              Couldn’t search this squad. Check your gear and try again.
            </p>
          )}
        </>
      )}
    </section>
  );
}
