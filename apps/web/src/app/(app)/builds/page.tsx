"use client";

import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { DetailRow } from "@workspace/ui/components/page-grid";
import { Select } from "@workspace/ui/components/select";
import { useQuery } from "convex/react";
import { ChevronDown } from "lucide-react";
import { parseAsString, useQueryStates } from "nuqs";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { Suspense, use, useMemo, useState } from "react";
import { AccountView, useAccount } from "@/account";
import { EmptyState } from "@/app/empty-state";
import type { Patch } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { useBundle } from "@/game-data/use-bundle";
import { api } from "../../../../../../convex/_generated/api";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import { Details } from "./details";
import type { Equipment } from "./details-data";
import { Results } from "./results";
import { Picture, resonatorName } from "./swaps";

const filters = {
  resonator: parseAsString,
  er: parseAsString,
  crit: parseAsString,
};
const costKey = "wuwakit_echo_cost_limit";
const costs = Array.from({ length: 13 }, (_, i) => String(i));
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

interface Data {
  bundle: GameDataBundle;
  bundleUrl?: string;
  patch: Patch;
}
function SyncedControls(props: Data) {
  const version = useQuery(api.gameData.activeVersion);
  return (
    <Controls
      {...props}
      bundleUrl={
        version?.gameDataHash.toLowerCase() === props.patch.hash
          ? version.gameDataUrl
          : undefined
      }
    />
  );
}

function CheckDetails({
  id,
  incomplete,
  edit,
}: {
  id: number;
  incomplete: boolean;
  edit: () => void;
}) {
  const { records, gaps, source } = useAccount();

  const echoes = records.echoes.filter((e) => e.equippedBy === id);
  const weapon = records.weapons.find((w) => w.equippedBy === id);
  const missingGear =
    echoes.some((e) => e.equippedSlot === undefined) ||
    gaps.some(
      ({ record }) =>
        record.id === weapon?.instanceId ||
        echoes.some((e) => e.instanceId === record.id)
    );
  if (!(incomplete || missingGear)) {
    return null;
  }
  if (source === "synced") {
    return <SyncedDetails edit={edit} />;
  }
  return <EditButton edit={edit} />;
}
function SyncedDetails({ edit }: { edit: () => void }) {
  const pairing = useQuery(api.devices.pairingState);
  if (!pairing) {
    return null;
  }
  if (pairing?.device) {
    return (
      <p role="status">Only your paired desktop can update your account.</p>
    );
  }
  return <EditButton edit={edit} />;
}
function EditButton({ edit }: { edit: () => void }) {
  return (
    <Button className="mt-5 self-start" onClick={edit}>
      Check details
    </Button>
  );
}

function searchMessage(
  owned: boolean,
  selected: string | null,
  incomplete: boolean,
  invalid: boolean
) {
  let message: [string, string] | undefined;
  if (!owned) {
    message = selected
      ? [
          "Resonator not found",
          "This account doesn’t include that Resonator. Choose another.",
        ]
      : [
          "Compare builds",
          "Choose a Resonator to see what you can change with gear you own.",
        ];
  } else if (incomplete) {
    message = [
      "Details missing",
      "We need the missing Resonator details before we can search.",
    ];
  } else if (invalid) {
    message = [
      "Check the minimum",
      "Enter zero or a higher number for each floor.",
    ];
  }
  return message;
}

function Controls({ bundle, patch, bundleUrl }: Data) {
  const { records, gaps, revision, loading } = useAccount();
  const [editing, edit] = useState<Equipment & { original: string }>();
  const [query, update] = useQueryStates(filters);
  const [cost, setCost] = useState(savedCost);
  const [storageFailed, setStorageFailed] = useState(false);
  const [scenarioId, setScenario] = useState("");
  const [loadout, setLoadout] = useState("all");
  const id = Number(query.resonator);

  const owned = records.resonators.find((r) => r.resonatorId === id);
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
  const selected = bundle.entities.resonators.find((r) => r.id === id);
  const name = resonatorName(bundle, id);
  if (editing && editing.resonator.resonatorId === id) {
    return (
      <Details
        {...editing}
        bundle={bundle}
        bundleUrl={bundleUrl}
        close={() => edit(undefined)}
      />
    );
  }
  if (loading) {
    return <LoadingBuilds />;
  }
  const empty = emptyInventory(records);
  if (empty) {
    return empty;
  }
  const picker = (
    <label className="relative mb-5 flex min-h-12 max-w-full items-center gap-2.5 self-start rounded-full border-[1.5px] border-current py-1 pr-3.5 pl-1 font-semibold focus-within:outline-3 focus-within:outline-offset-3 min-[701px]:mb-7">
      {owned && (
        <Picture bundleUrl={bundleUrl} entity={selected?.entity} portrait />
      )}
      <span>{owned ? name : "Select a Resonator"}</span>
      <ChevronDown aria-hidden className="size-5 shrink-0" />
      <select
        aria-label="Resonator"
        className="absolute inset-0 size-full cursor-pointer opacity-0"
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
            {resonatorName(bundle, resonatorId)}
          </option>
        ))}
      </select>
    </label>
  );
  const settings = (
    <DetailRow
      key="settings"
      title="Minimum stats"
      value={
        defaults && valid
          ? `Energy Regen ${er}%, Crit. Rate ${crit}%`
          : undefined
      }
    >
      <p>
        Changing a value starts a new search. All owned gear includes items worn
        by other Resonators.
      </p>
      <div className="text-foreground mt-4 grid gap-4 sm:grid-cols-2">
        <label className="min-w-0">
          Scenario
          <Select
            disabled={!defaults}
            onChange={(e) => setScenario(e.target.value)}
            value={scenario ?? ""}
          >
            {scenarios.map((s) => (
              <option key={s.id}>{s.id}</option>
            ))}
          </Select>
        </label>
        <label className="min-w-0">
          Loadout
          <Select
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
          </Select>
        </label>
        {(["er", "crit"] as const).map((key) => (
          <label className="min-w-0" key={key}>
            {key === "er" ? "Energy Regen" : "Crit. Rate"} floor (%)
            <Input
              className="mt-1"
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
          <Select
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
          </Select>
        </label>
      </div>
      {!!storageFailed && (
        <p role="alert">This browser could not save the cost limit.</p>
      )}
    </DetailRow>
  );
  return (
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
      bundleUrl={bundleUrl}
      details={
        owned && (
          <CheckDetails
            edit={() =>
              edit({
                resonator: owned,
                weapon,
                echoes,
                original: revision ?? JSON.stringify(records),
              })
            }
            id={id}
            incomplete={incomplete}
          />
        )
      }
      message={searchMessage(
        !!owned,
        query.resonator,
        incomplete,
        !!defaults && !valid
      )}
      name={name}
      patch={patch}
      picker={picker}
      request={request}
      requested={requested}
      settings={settings}
      support={defaults?.score.kind === "stat_weights"}
    />
  );
}

function LoadingBuilds() {
  return (
    <EmptyState standalone title="Loading builds">
      <p role="status">We’re loading the gear needed for the search.</p>
    </EmptyState>
  );
}

function BuildData({ patch }: { patch: Patch }) {
  const { source } = useAccount();
  const bundle = useBundle(patch);
  if (bundle === null) {
    return (
      <EmptyState standalone title="Game data unavailable">
        <p role="alert">Reload to try again.</p>
      </EmptyState>
    );
  }
  if (!bundle) {
    return <LoadingBuilds />;
  }
  const View = source === "synced" ? SyncedControls : Controls;
  return <View bundle={bundle} patch={patch} />;
}

export default function BuildPage() {
  const patch = use(ActivePatch);
  return (
    <div className="has-[section_h1]:[&>h1]:hidden">
      <h1 className="sr-only">Builds</h1>
      <AccountView>
        <Suspense>
          <NuqsAdapter>
            {!!patch && <BuildData key={patch.hash} patch={patch} />}
          </NuqsAdapter>
        </Suspense>
      </AccountView>
    </div>
  );
}

function emptyInventory(records: ReturnType<typeof useAccount>["records"]) {
  if (!(records.weapons.length || records.echoes.length)) {
    return (
      <EmptyState standalone title="No gear yet">
        Add gear to your account to compare builds.
      </EmptyState>
    );
  }
  if (!records.resonators.length) {
    return (
      <EmptyState standalone title="No Resonators yet">
        We need a Resonator to compare builds.
      </EmptyState>
    );
  }
  return null;
}
