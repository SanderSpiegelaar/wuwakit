"use client";

import { Button } from "@workspace/ui/components/button";
import { ConvexClient } from "convex/browser";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { createContext, useEffect, useState } from "react";
import { runtime } from "@/lib/runtime";
import { api } from "../../../../convex/_generated/api";
import type { Patch } from "./cache";
import { loader } from "./load";

export function useGameData() {
  const [patch, setPatch] = useState<Patch | null>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (attempt > 0) {
      setPatch(undefined);
    }
    const data = loader((next) => setPatch(next ?? null));
    let closed = false;
    let client: ConvexClient | undefined;
    let latest: Parameters<typeof data.update>[0] = null;
    // The loader stops retrying after a few minutes.
    const online = () => runtime.runFork(data.update(latest));
    window.addEventListener("online", online);
    runtime.runPromise(data.restore).then(() => {
      const url = process.env.NEXT_PUBLIC_CONVEX_URL;
      if (closed || !url) {
        return;
      }
      client = new ConvexClient(url);
      client.onUpdate(
        api.gameData.activeVersion,
        {},
        (version) => {
          latest = version;
          runtime.runFork(data.update(version));
        },
        () => runtime.runFork(data.update(null))
      );
    });
    return () => {
      closed = true;
      window.removeEventListener("online", online);
      data.close();
      client?.close();
    };
  }, [attempt]);

  return { patch, retry: () => setAttempt((n) => n + 1) };
}

// A separate file that only the browser tests download.
const SolverFixture =
  process.env.NEXT_PUBLIC_SOLVER_E2E === "1"
    ? dynamic(
        () => import("../../e2e/solver-fixture").then((m) => m.SolverFixture),
        { loading: () => null }
      )
    : undefined;

export const ActivePatch = createContext<Patch | null | undefined>(undefined);

export function GameDataStatus({ children }: { children: ReactNode }) {
  const { patch, retry } = useGameData();
  return (
    <ActivePatch value={patch}>
      {children}
      <div
        className="text-muted-foreground mt-8 flex flex-wrap items-center justify-end gap-3 text-[0.9375rem]"
        role="status"
      >
        {!!patch && <span>Game data · Patch {patch.version}</span>}
        {!!(SolverFixture && patch) && <SolverFixture patch={patch} />}
        {patch === null && (
          <>
            <span>
              Game data unavailable. We need game data to check your gear.
            </span>
            <Button onClick={retry} size="sm" variant="outline">
              Reload
            </Button>
          </>
        )}
      </div>
    </ActivePatch>
  );
}
