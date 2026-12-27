"use client";

import { Button } from "@workspace/ui/components/button";
import { useQuery } from "convex/react";
import { Effect } from "effect";
import { Fragment, use, useEffect, useState } from "react";
import { useAllPages } from "@/account/pages";
import { PersonalView } from "@/app/account";
import type { Patch } from "@/game-data/cache";
import { readCache } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { runtime } from "@/lib/runtime";
import { Solver } from "@/workers/solver-client";
import { api } from "../../../../../../convex/_generated/api";
import type { ConfirmedBanner } from "../../../../../../packages/shared-types/src/generated/ConfirmedBanner";
import type { ConveneCoverage } from "../../../../../../packages/shared-types/src/generated/ConveneCoverage";
import type { ConvenePull } from "../../../../../../packages/shared-types/src/generated/ConvenePull";
import type { ConveneState } from "../../../../../../packages/shared-types/src/generated/ConveneState";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { Pool } from "../../../../../../packages/shared-types/src/generated/Pool";

function Pity({ history, patch }: { history: string; patch: Patch }) {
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
    return <p role="status">Calculating pity…</p>;
  }
  if (!answer.state) {
    return <p role="alert">Could not calculate pity or guarantee.</p>;
  }
  const { pity, pityExact, guaranteed } = answer.state;
  const guarantee = guaranteed ? "yes" : "no";
  const label = guaranteed === null ? "unknown" : guarantee;
  return (
    <div className="font-medium" role="status">
      <p>5-star pity · {pityExact ? pity : `at least ${pity}`}</p>
      <p>Featured guarantee · {label}</p>
    </div>
  );
}

interface HistoryProps {
  coverage: ConveneCoverage;
  patch: Patch;
  pulls: ConvenePull[];
}

function BannerPages({
  banners = [],
  cursor = null,
  ...history
}: HistoryProps & { banners?: ConfirmedBanner[]; cursor?: string | null }) {
  const { cardPoolType, lastImportAt } = history.coverage;
  // Only the intervals matter. Rust compares each pull on its own time basis.
  const result = useQuery(api.gameData.bannersByPool, {
    cardPoolType,
    cursor,
    now: { utc: lastImportAt, server: lastImportAt },
  });
  if (!result) {
    return <p role="status">Loading banners…</p>;
  }
  const rows = banners.concat(
    result.page.map(({ banner: { patchVersion, sourceUrl, ...row } }) => row)
  );
  if (!result.isDone) {
    return (
      <BannerPages {...history} banners={rows} cursor={result.continueCursor} />
    );
  }
  const { coverage, pulls, patch } = history;
  return (
    <Pity
      history={JSON.stringify({ coverage, pulls, banners: rows })}
      patch={patch}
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
      <ol className="space-y-2 border-l pl-4">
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

function History({ coverage, patch }: Omit<HistoryProps, "pulls">) {
  const { results, status } = useAllPages(api.account.listPulls, {
    cardPoolType: coverage.cardPoolType,
  });
  return (
    <>
      <p>
        Last import · {new Date(coverage.lastImportAt).toUTCString()} ·{" "}
        {coverage.lastImportOutcome.replace("_", " ")}
      </p>
      {coverage.gapEndsAt !== undefined && (
        <p>
          History is incomplete. Only pulls since the gap count toward pity.
        </p>
      )}
      {status === "Exhausted" ? (
        <>
          <BannerPages coverage={coverage} patch={patch} pulls={results} />
          {results.length ? (
            <Timeline gapEndsAt={coverage.gapEndsAt} pulls={results} />
          ) : (
            <p>No pulls yet. Import and sync this pool from the desktop app.</p>
          )}
        </>
      ) : (
        <p role="status">Loading history…</p>
      )}
    </>
  );
}

function Pools({ patch }: { patch: Patch }) {
  const coverage = useQuery(api.account.listCoverage);
  const [pools, setPools] = useState<Pool[] | null>();
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    let closed = false;
    readCache()
      .then((entries) => {
        const bytes = entries.find(
          (entry) => entry.patch.hash === patch.hash
        )?.bytes;
        const bundle: GameDataBundle = JSON.parse(
          new TextDecoder().decode(bytes)
        );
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
    <div className="mt-5 max-w-xl space-y-4">
      <label className="block space-y-2">
        Pool
        <select
          className="bg-card block min-h-11 w-full rounded-lg border px-3"
          onChange={(event) => setSelected(Number(event.target.value))}
          value={pool.cardPoolType}
        >
          {pools.map(({ cardPoolType, name }) => (
            <option key={cardPoolType} value={cardPoolType}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <p className="text-muted-foreground text-sm">
        5-star cap · {pool.fiveStarPityPulls ?? "unknown"} / 4-star cap ·{" "}
        {pool.fourStarPityPulls ?? "unknown"}
      </p>
      {record ? (
        <History coverage={record} key={pool.cardPoolType} patch={patch} />
      ) : (
        <p>No pulls yet. Import and sync this pool from the desktop app.</p>
      )}
    </div>
  );
}

export default function Convene() {
  const patch = use(ActivePatch);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Convene</h1>
      <PersonalView>
        {patch && <Pools key={patch.hash} patch={patch} />}
      </PersonalView>
    </>
  );
}
