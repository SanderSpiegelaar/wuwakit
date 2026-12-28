"use client";

import { AnswerPanel, PageGrid } from "@workspace/ui/components/page-grid";
import { useQuery } from "convex/react";
import { use, useState } from "react";
import { AccountView, useAccount } from "@/account";
import { EmptyState } from "@/app/empty-state";
import type { Patch } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { useBundle } from "@/game-data/use-bundle";
import { api } from "../../../../../../../convex/_generated/api";
import type { GameDataBundle } from "../../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { MaterialBalance } from "../../../../../../../packages/shared-types/src/generated/MaterialBalance";
import type { Scenario } from "../../../../../../../packages/shared-types/src/generated/Scenario";
import { Amount, Balances, quantity } from "./controls";
import { Calendar, Ranking, Sources } from "./results";
import { usePlan } from "./use-plan";

const unknownBalances: MaterialBalance[] = [];
const dailyLimit = 0xff_ff_ff_ff;
const maxDays = 365;
function Planner({
  bundle,
  patch,
  scenario,
  balances,
}: SquadProps & {
  balances: MaterialBalance[];
}) {
  const { records, revision, source } = useAccount();
  const account =
    revision ??
    JSON.stringify({
      schemaVersion: bundle.requiredWosSchemaVersion,
      patch: bundle.patch,
      ...records,
    });
  const [daily, setDaily] = useState("240");
  const [duration, setDuration] = useState("7");
  const days = quantity(duration, 1, maxDays);
  const waveplates = quantity(daily, 1, dailyLimit);
  const plan = usePlan(patch, scenario, account, balances, waveplates, days);
  return (
    <PageGrid
      answer={
        <AnswerPanel className="[@media(min-width:1101px)_and_(min-height:820px)]:static">
          <h2 className="mb-3">Farming plan</h2>
          <p className="text-muted-foreground">
            One scenario with Augusta, Mortefi and Verina in their equipped
            gear. Damage hasn’t been checked against recorded hits. Tacet Fields
            aren’t ranked.
          </p>
          <div className="mt-6 grid grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)] items-start gap-3">
            <Amount
              label="Waveplates per day"
              max={dailyLimit}
              min={1}
              onChange={setDaily}
              value={daily}
            />
            <Amount
              label="Days"
              max={maxDays}
              min={1}
              onChange={setDuration}
              value={duration}
            />
          </div>
          <h3 className="mt-7 mb-2 font-semibold">Materials on hand</h3>
          <p className="text-muted-foreground text-[0.9375rem]">
            {source === "local"
              ? "All balances are unknown. Sign in and use My account to save balances. "
              : "Clear a balance to mark it unknown. "}
            For unknown balances, the plan assumes you own none.
          </p>
          {source === "synced" && (
            <Balances balances={balances} bundle={bundle} />
          )}
          <Sources bundle={bundle} />
        </AnswerPanel>
      }
    >
      {!(days && waveplates) && (
        <p role="status">Check the daily budget and number of days.</p>
      )}
      {!!(days && waveplates) && plan === undefined && (
        <p role="status">Ranking upgrades…</p>
      )}
      {plan === null && (
        <p role="alert">
          Couldn’t rank these upgrades. Check the three Resonators’ levels,
          skills and equipped weapons, then try again.
        </p>
      )}
      {!!plan && (
        <>
          <Ranking bundle={bundle} plan={plan} />
          <Calendar bundle={bundle} plan={plan} />
        </>
      )}
    </PageGrid>
  );
}

interface SquadProps {
  bundle: GameDataBundle;
  patch: Patch;
  scenario: Scenario;
}

function SyncedPlan(props: SquadProps) {
  const balances = useQuery(api.account.listMaterials, {});
  return balances ? (
    <Planner {...props} balances={balances} />
  ) : (
    <p role="status">Loading balances…</p>
  );
}

function Farming({ patch }: { patch: Patch }) {
  const bundle = useBundle(patch);
  const { loading, records, source } = useAccount();
  if (bundle === null) {
    return <p role="alert">Couldn’t read this patch.</p>;
  }
  if (loading || !bundle) {
    return <p role="status">Checking gear and materials…</p>;
  }
  const scenario = bundle.scenarios.find(
    (s) =>
      s.resonatorIds.length === 3 &&
      [1306, 1204, 1503].every((id) => s.resonatorIds.includes(id))
  );
  if (!scenario) {
    return (
      <EmptyState title="Squad unavailable">
        This patch has no scenario for Augusta, Mortefi and Verina.
      </EmptyState>
    );
  }
  const missing = scenario.resonatorIds.filter(
    (id) =>
      !(
        records.resonators.some((r) => r.resonatorId === id) &&
        records.weapons.some((w) => w.equippedBy === id)
      )
  );
  if (missing.length) {
    return (
      <EmptyState title="Complete your squad">
        Farming needs Augusta, Mortefi and Verina. Add a Resonator and equipped
        weapon for{" "}
        {missing
          .map(
            (id) =>
              bundle.entities.resonators.find((r) => r.id === id)?.entity.names
                .en
          )
          .join(", ")}
        .
      </EmptyState>
    );
  }
  const props = { bundle, patch, scenario };
  return source === "synced" ? (
    <SyncedPlan {...props} />
  ) : (
    <Planner {...props} balances={unknownBalances} />
  );
}
export default function FarmingPage() {
  const patch = use(ActivePatch);
  return (
    <>
      <h1 className="sr-only">Farming</h1>
      <AccountView>
        {!!patch && <Farming key={patch.hash} patch={patch} />}
      </AccountView>
    </>
  );
}
