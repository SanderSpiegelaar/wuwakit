"use client";

import { Input } from "@workspace/ui/components/input";
import { Effect } from "effect";
import { parseAsString, useQueryStates } from "nuqs";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { Suspense, use, useEffect, useMemo, useState } from "react";
import { AccountView, useAccount } from "@/account";
import type { Patch } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { runtime } from "@/lib/runtime";
import { Solver } from "@/workers/solver-client";
import type { GameDataBundle } from "../../../../../packages/shared-types/src/generated/GameDataBundle";
import { Results } from "./results";

const filters = {
  resonator: parseAsString,
  er: parseAsString,
  crit: parseAsString,
};
const costKey = "wuwakit_echo_cost_limit";
const costs = Array.from({ length: 13 }, (_, i) => String(i));
const select =
  "border-input bg-background mt-1 h-10 w-full rounded-lg border px-2";

function savedCost() {
  try {
    const value = localStorage.getItem(costKey);
    if (value && costs.includes(value)) {
      return value;
    }
  } catch {
    // The limit still works for this visit when storage is disabled.
  }
  return "12";
}

function Controls({ bundle, patch }: { bundle: GameDataBundle; patch: Patch }) {
  const { records, gaps, revision } = useAccount();
  const [query, update] = useQueryStates(filters);
  const [cost, setCost] = useState(savedCost);
  const [storageFailed, setStorageFailed] = useState(false);
  const [scenarioId, setScenario] = useState("");
  const [loadout, setLoadout] = useState("all");
  const id = Number(query.resonator);
  const owned = records.resonators.some((r) => r.resonatorId === id);
  const defaults = bundle.resonatorDefaults.find((r) => r.resonatorId === id);
  const scenarios = bundle.scenarios.filter((s) => s.resonatorIds.includes(id));
  const scenario =
    scenarios.find((s) => s.id === scenarioId)?.id ?? defaults?.scenarioId;
  const er = query.er ?? String(defaults?.energyRegenFloorPct ?? "");
  const crit = query.crit ?? String(defaults?.critRateFloorPct ?? "");
  const weapon = records.weapons.find((w) => w.equippedBy === id);
  const echoes = useMemo(
    () => records.echoes.filter((e) => e.equippedBy === id),
    [records.echoes, id]
  );
  const requested = useMemo(() => {
    const team = bundle.scenarios.find((s) => s.id === scenario)
      ?.resonatorIds ?? [id];
    return team.filter(
      (member) =>
        records.resonators.some((r) => r.resonatorId === member) &&
        !gaps.some(
          (g) => g.record.kind === "resonator" && g.record.id === member
        )
    );
  }, [bundle, scenario, id, records.resonators, gaps]);
  const incomplete = !requested.includes(id);
  const valid = [er, crit].every(
    (v) => v.trim() !== "" && Number.isFinite(Number(v)) && Number(v) >= 0
  );
  const request = useMemo(() => {
    const include: string[] = [];
    if (loadout === "weapon" && weapon) {
      include.push(weapon.instanceId);
    }
    if (loadout === "echoes") {
      include.push(...echoes.map((e) => e.instanceId));
    }
    return {
      kind: "search" as const,
      resonatorId: id,
      scenario: scenario ?? null,
      energyRegenFloorPct: defaults ? Number(er) : null,
      critRateFloorPct: defaults ? Number(crit) : null,
      costLimit: Number(cost),
      include,
      exclude: [],
      stage: null,
      shortlist: 16,
    };
  }, [cost, crit, defaults, echoes, er, id, loadout, scenario, weapon]);
  return (
    <>
      <div className="my-5 grid gap-4 text-sm sm:grid-cols-3">
        <label className="min-w-0">
          Resonator
          <select
            className={select}
            onChange={(event) => {
              setScenario("");
              setLoadout("all");
              void update({
                resonator: event.target.value || null,
                er: null,
                crit: null,
              });
            }}
            value={owned ? String(id) : ""}
          >
            <option value="">Select a Resonator</option>
            {records.resonators.map(({ resonatorId }) => (
              <option key={resonatorId} value={resonatorId}>
                {bundle.entities.resonators.find((r) => r.id === resonatorId)
                  ?.entity.names.en || `#${resonatorId}`}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          Scenario
          <select
            className={select}
            disabled={!defaults}
            onChange={(e) => setScenario(e.target.value)}
            value={scenario ?? ""}
          >
            {scenarios.map((s) => (
              <option key={s.id}>{s.id}</option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          Loadout
          <select
            className={select}
            disabled={!defaults}
            onChange={(e) => setLoadout(e.target.value)}
            value={loadout}
          >
            <option value="all">All owned gear</option>
            <option disabled={!weapon} value="weapon">
              Keep equipped weapon
            </option>
            <option disabled={!echoes.length} value="echoes">
              Keep equipped Echoes
            </option>
          </select>
        </label>
        {(["er", "crit"] as const).map((key) => (
          <label className="min-w-0" key={key}>
            {key === "er" ? "ER" : "Crit Rate"} floor (%)
            <Input
              className="mt-1 h-10"
              disabled={!defaults}
              min="0"
              onChange={(e) => void update({ [key]: e.target.value })}
              step="any"
              type="number"
              value={key === "er" ? er : crit}
            />
          </label>
        ))}
        <label>
          Echo cost limit
          <select
            className={select}
            onChange={(e) => {
              setCost(e.target.value);
              try {
                localStorage.setItem(costKey, e.target.value);
                setStorageFailed(false);
              } catch {
                setStorageFailed(true);
              }
            }}
            value={cost}
          >
            {costs.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      </div>
      {!!storageFailed && (
        <p role="alert">This browser could not save the cost limit.</p>
      )}
      {!!query.resonator && !owned && (
        <p role="status">This Resonator is missing from this account.</p>
      )}
      {!!owned && !!incomplete && (
        <p role="status">
          Complete the missing Resonator observations before searching.
        </p>
      )}
      {!!owned &&
        !incomplete &&
        (!defaults || valid ? (
          <Results
            account={
              revision ??
              JSON.stringify({
                schemaVersion: bundle.requiredWosSchemaVersion,
                patch: bundle.patch,
                ...records,
              })
            }
            bundle={bundle}
            patch={patch}
            request={request}
            requested={requested}
            support={defaults?.score.kind === "stat_weights"}
          />
        ) : (
          <p role="alert">Enter a non-negative number for each floor.</p>
        ))}
    </>
  );
}

function BuildData({ patch }: { patch: Patch }) {
  const { loading, records } = useAccount();
  const [bundle, setBundle] = useState<GameDataBundle | null>();
  useEffect(() => {
    let closed = false;
    runtime
      .runPromise(Effect.flatMap(Solver, (solver) => solver.bundle(patch)))
      .then((value) => {
        if (!closed) {
          setBundle(value);
        }
      })
      .catch(() => {
        if (!closed) {
          setBundle(null);
        }
      });
    return () => {
      closed = true;
    };
  }, [patch]);
  if (bundle === null) {
    return <p role="alert">Game data unavailable. Reload to try again.</p>;
  }
  if (!bundle || loading) {
    return <p role="status">Loading builds…</p>;
  }
  if (!records.resonators.length) {
    return <p>No Resonators observed yet.</p>;
  }
  return <Controls bundle={bundle} patch={patch} />;
}

export default function BuildPage() {
  const patch = use(ActivePatch);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Compare builds</h1>
      <AccountView>
        <Suspense>
          <NuqsAdapter>
            {!!patch && <BuildData key={patch.hash} patch={patch} />}
          </NuqsAdapter>
        </Suspense>
      </AccountView>
    </>
  );
}
