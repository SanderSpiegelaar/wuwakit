"use client";

import { Button } from "@workspace/ui/components/button";
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import { Select } from "@workspace/ui/components/select";
import { useQuery } from "convex/react";
import { Effect } from "effect";
import { Fragment, use, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAllPages } from "@/account/pages";
import { PersonalView } from "@/app/(app)/account";
import type { Patch } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { runtime } from "@/lib/runtime";
import { Solver } from "@/workers/solver-client";
import { api } from "../../../../../../../convex/_generated/api";
import type { ConfirmedBanner } from "../../../../../../../packages/shared-types/src/generated/ConfirmedBanner";
import type { ConveneCoverage } from "../../../../../../../packages/shared-types/src/generated/ConveneCoverage";
import type { ConvenePull } from "../../../../../../../packages/shared-types/src/generated/ConvenePull";
import type { ConveneState } from "../../../../../../../packages/shared-types/src/generated/ConveneState";
import type { Pool } from "../../../../../../../packages/shared-types/src/generated/Pool";

function Pity({
  coverage,
  target,
  history,
  patch,
  pool,
}: {
  coverage: ConveneCoverage;
  target: HTMLDivElement;
  history: string;
  patch: Patch;
  pool: Pool;
}) {
  const [answer, setAnswer] = useState<{
    history: string;
    state: ConveneState | null;
  } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    runtime
      .runPromise(
        Effect.flatMap(Solver, (solver) => solver.pity(patch, history)),
        { signal: controller.signal }
      )
      .then(
        (state) => setAnswer({ history, state }),
        () => {
          if (!controller.signal.aborted) {
            setAnswer({ history, state: null });
          }
        }
      );
    return () => controller.abort();
  }, [history, patch]);
  if (answer?.history !== history) {
    return createPortal(<p role="status">Calculating pity…</p>, target);
  }
  if (!answer.state) {
    return createPortal(
      <p role="alert">Could not calculate pity or guarantee.</p>,
      target
    );
  }
  const { pity, pityExact, guaranteed } = answer.state;
  const guarantee = guaranteed ? "Yes" : "No";
  const explanation = guaranteed
    ? "The next 5-star is guaranteed to be featured."
    : "The next 5-star is not guaranteed to be featured.";
  return (
    <>
      {createPortal(
        <div role="status">
          <p className="display-heading text-[1.75rem] min-[701px]:text-[2rem]">
            {!pityExact && "At least "}
            <span className="mb-3.5 -ml-1 block text-[5.75rem] leading-[0.9] tracking-[-0.04em] [font-stretch:108%] min-[701px]:mb-5 min-[701px]:text-[8rem] min-[1101px]:text-[9.25rem]">
              {pity}
            </span>{" "}
            {pity === 1 ? "pull" : "pulls"} since the last 5‑star
          </p>
          {!pityExact && (
            <p className="border-input mt-8 rounded-sm border-[1.5px] border-dashed px-3.5 py-2 text-[0.9375rem] font-medium">
              {coverage.lastImportOutcome === "in_progress" &&
                "Import in progress. "}
              {coverage.gapEndsAt !== undefined && "Older pulls are missing. "}
              The exact count is unknown.
            </p>
          )}
        </div>,
        target
      )}
      {pool.guarantee !== "none" && (
        <DetailRow
          title="Featured guarantee"
          value={guaranteed === null ? "Unknown" : guarantee}
        >
          {guaranteed === null ? (
            "We can’t tell from this history whether the next 5-star is guaranteed to be featured."
          ) : (
            <span>{explanation}</span>
          )}
        </DetailRow>
      )}
    </>
  );
}

interface HistoryProps {
  coverage: ConveneCoverage;
  patch: Patch;
  pool: Pool;
  pulls: ConvenePull[];
  target: HTMLDivElement;
}

function BannerPages({
  banners = [],
  cursor = null,
  ...history
}: HistoryProps & { banners?: ConfirmedBanner[]; cursor?: string | null }) {
  const { cardPoolType } = history.coverage;
  // Only the intervals matter, and a constant time lets players share the cached result.
  const result = useQuery(api.gameData.bannersByPool, {
    cardPoolType,
    cursor,
    now: { utc: 0, server: 0 },
  });
  if (!result) {
    return createPortal(<p role="status">Loading banners…</p>, history.target);
  }
  const rows = banners.concat(
    result.page.map(({ banner: { patchVersion, sourceUrl, ...row } }) => row)
  );
  if (!result.isDone) {
    return (
      <BannerPages {...history} banners={rows} cursor={result.continueCursor} />
    );
  }
  const { coverage, pulls, patch, pool } = history;
  return (
    <Pity
      coverage={coverage}
      history={JSON.stringify({ coverage, pulls, banners: rows })}
      patch={patch}
      pool={pool}
      target={history.target}
    />
  );
}

const pageSize = 50;

function Timeline({
  pulls,
  gapEndsAt,
}: {
  gapEndsAt?: number;
  pulls: ConvenePull[];
}) {
  const [offset, setOffset] = useState(0);
  const end = pulls.length - offset;
  const start = Math.max(0, end - pageSize);
  const rows = pulls.slice(start, end);
  const boundary =
    gapEndsAt === undefined
      ? -1
      : pulls.findIndex((pull) => pull.pulledAt >= gapEndsAt);
  const gap =
    gapEndsAt === undefined ? null : (
      <li className="border-y border-dashed py-3 font-medium">
        History gap · Missing pulls before {new Date(gapEndsAt).toUTCString()}
      </li>
    );
  return (
    <section aria-label="Pull timeline" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          disabled={!start}
          onClick={() => setOffset(offset + pageSize)}
          variant="outline"
        >
          Older
        </Button>
        <span role="status">
          {start + 1}–{end} of {pulls.length}
        </span>
        <Button
          disabled={!offset}
          onClick={() => setOffset(offset - pageSize)}
          variant="outline"
        >
          Newer
        </Button>
      </div>
      <ol className="text-foreground space-y-3 border-l pl-4">
        {rows.map((pull, i) => (
          <Fragment key={pull.pullHash}>
            {start + i === boundary && gap}
            <li className="wrap-anywhere">
              <span>{pull.name.trim() || "Unknown item"}</span> ·{" "}
              {pull.qualityLevel}-star
              <p className="text-muted-foreground text-sm">
                {pull.rawServerTime} · {pull.serverRegion} server time
              </p>
            </li>
          </Fragment>
        ))}
        {!offset && boundary === -1 && gap}
      </ol>
    </section>
  );
}

function History({
  coverage,
  patch,
  pool,
  target,
}: Omit<HistoryProps, "pulls">) {
  const { results, status } = useAllPages(api.account.listPulls, {
    cardPoolType: coverage.cardPoolType,
  });
  const gap = coverage.gapEndsAt !== undefined;
  const imported = new Date(coverage.lastImportAt).toUTCString();
  return (
    <>
      {status !== "Exhausted" &&
        createPortal(<p role="status">Loading history…</p>, target)}
      {status === "Exhausted" && (
        <>
          <BannerPages
            coverage={coverage}
            patch={patch}
            pool={pool}
            pulls={results}
            target={target}
          />
          {results.length ? (
            <DetailRow
              title="Pull history"
              value={gap ? "History gap" : results.length}
            >
              {gap && (
                <p className="mb-4">
                  History is incomplete. Only pulls since the gap count toward
                  pity.
                </p>
              )}
              <Timeline gapEndsAt={coverage.gapEndsAt} pulls={results} />
            </DetailRow>
          ) : (
            <DetailRow title="Pull history" value="No pulls yet">
              No history has synced for this banner.
            </DetailRow>
          )}
        </>
      )}
      <DetailRow
        title="Last import"
        value={coverage.lastImportOutcome.replace("_", " ")}
      >
        {imported}
      </DetailRow>
    </>
  );
}

function NoPulls() {
  return (
    <>
      <p className="display-heading text-[1.75rem] min-[701px]:text-[2rem]">
        No pulls yet
      </p>
      <p className="text-muted-foreground mt-3">
        No history has synced for this banner.
      </p>
    </>
  );
}

function Pools({ patch }: { patch: Patch }) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const coverage = useQuery(api.account.listCoverage);
  const [pools, setPools] = useState<Pool[] | null>();
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    let closed = false;
    runtime
      .runPromise(Effect.flatMap(Solver, (solver) => solver.bundle(patch)))
      .then((bundle) => {
        if (!closed) {
          setPools(bundle.convene.pools);
        }
      })
      .catch(() => {
        if (!closed) {
          setPools(null);
        }
      });
    return () => {
      closed = true;
    };
  }, [patch]);
  if (pools === null) {
    return <p role="alert">Pool data unavailable. Reload to try again.</p>;
  }
  if (!(coverage && pools)) {
    return <p role="status">Loading pools…</p>;
  }
  const pool =
    pools.find(
      (item) => item.cardPoolType === (selected ?? coverage[0]?.cardPoolType)
    ) ?? pools[0];
  if (!pool) {
    return <p>No pools in this patch.</p>;
  }
  const record = coverage.find((row) => row.cardPoolType === pool.cardPoolType);
  return (
    <PageGrid
      answer={
        <AnswerPanel aria-label="Convene history">
          <div className="mb-[26px] w-fit max-w-full">
            <Select
              aria-label="Convene banner"
              className="bg-card h-12 pl-3.5"
              onChange={(event) => setSelected(Number(event.target.value))}
              value={pool.cardPoolType}
            >
              {pools.map(({ cardPoolType, name }) => (
                <option key={cardPoolType} value={cardPoolType}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
          <div ref={setTarget}>{!record && <NoPulls />}</div>
        </AnswerPanel>
      }
    >
      <h2 className="mb-4 min-[701px]:mb-7">Convene history</h2>
      <div key={pool.cardPoolType}>
        {!!record && !!target && (
          <History
            coverage={record}
            patch={patch}
            pool={pool}
            target={target}
          />
        )}
        <DetailRow title="Pity limits">
          <p>5-star cap · {pool.fiveStarPityPulls ?? "unknown"}</p>
          <p>4-star cap · {pool.fourStarPityPulls ?? "unknown"}</p>
        </DetailRow>
      </div>
    </PageGrid>
  );
}

export default function Convene() {
  const patch = use(ActivePatch);
  return (
    <>
      <h1 className="sr-only">Convene</h1>
      <PersonalView>
        {patch && <Pools key={patch.hash} patch={patch} />}
      </PersonalView>
    </>
  );
}
