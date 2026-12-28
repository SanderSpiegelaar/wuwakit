"use client";

import { Effect } from "effect";
import { useEffect, useState } from "react";
import { runtime } from "@/lib/runtime";
import { Solver } from "@/workers/solver-client";
import type { GameDataBundle } from "../../../../packages/shared-types/src/generated/GameDataBundle";
import type { Patch } from "./cache";
import { readCache } from "./cache";

async function cachedBundle(patch: Patch) {
  const entries = await readCache();
  const bytes = entries.find((entry) => entry.patch.hash === patch.hash)?.bytes;
  if (!bytes) {
    throw new Error("Bundle unavailable");
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as GameDataBundle;
}

export function useBundle(patch?: Patch | null) {
  const [state, setState] = useState<{
    hash: string;
    bundle: GameDataBundle | null;
  }>();
  useEffect(() => {
    if (!patch) {
      return;
    }
    let closed = false;
    const { hash } = patch;
    runtime
      .runPromise(Effect.flatMap(Solver, (solver) => solver.bundle(patch)))
      .catch(() => cachedBundle(patch))
      .then(
        (bundle) => {
          if (!closed) {
            setState({ bundle, hash });
          }
        },
        () => {
          if (!closed) {
            setState({ bundle: null, hash });
          }
        }
      );
    return () => {
      closed = true;
    };
  }, [patch]);
  if (!state || state.hash !== patch?.hash) {
    return;
  }
  return state.bundle;
}
