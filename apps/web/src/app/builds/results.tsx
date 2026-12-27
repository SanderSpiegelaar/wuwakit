// @effect-diagnostics unstableApiUsage:off
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Effect } from "effect";
import { use, useEffect, useId, useState } from "react";
import { useAccount } from "@/account";
import type { Patch } from "@/game-data/cache";
import { runtime } from "@/lib/runtime";
import type { BuildSheet, Solution } from "@/workers/solver-client";
import { progress, Solver } from "@/workers/solver-client";
import type { Bottleneck } from "../../../../../packages/shared-types/src/generated/Bottleneck";
import type { EchoItem } from "../../../../../packages/shared-types/src/generated/EchoItem";
import type { GameDataBundle } from "../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { Loadout } from "../../../../../packages/shared-types/src/generated/Loadout";
import type { SolverRequest } from "../../../../../packages/shared-types/src/generated/SolverRequest";
import type { WeaponItem } from "../../../../../packages/shared-types/src/generated/WeaponItem";

type Search = Extract<SolverRequest, { kind: "search" }>;
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 2,
});
const signed = new Intl.NumberFormat("en-US", {
  signDisplay: "exceptZero",
  maximumFractionDigits: 2,
});
const slots = ["Main Echo", "Echo 2", "Echo 3", "Echo 4", "Echo 5"];

function weaponLabel(bundle: GameDataBundle, weapon: WeaponItem | undefined) {
  if (!weapon) {
    return "Unknown";
  }
  const name =
    bundle.entities.weapons.find((w) => w.id === weapon.weaponId)?.entity.names
      .en || `#${weapon.weaponId}`;
  return `${name} · Lv. ${weapon.level ?? "?"} · Rank ${weapon.rank ?? "?"}`;
}

function echoLabel(bundle: GameDataBundle, echo: EchoItem | undefined) {
  if (!echo) {
    return "—";
  }
  const name =
    bundle.entities.echoes.find((e) => e.id === echo.echoId)?.entity.names.en ||
    `#${echo.echoId}`;
  return `${name} · Lv. ${echo.level ?? "?"}`;
}

function Gear({
  bundle,
  id,
  loadout,
}: {
  bundle: GameDataBundle;
  id: number;
  loadout?: Loadout;
}) {
  const { records } = useAccount();
  const weapon = records.weapons.find((w) =>
    loadout ? w.instanceId === loadout.weaponInstanceId : w.equippedBy === id
  );
  const equipped = records.echoes.filter((e) => e.equippedBy === id);
  return (
    <dl className="mt-4 space-y-2 text-sm">
      <div>
        <dt className="text-muted-foreground">Weapon</dt>
        <dd>{weaponLabel(bundle, weapon)}</dd>
      </div>
      {slots.map((label, i) => {
        const echo = loadout
          ? records.echoes.find(
              (e) => e.instanceId === loadout.echoInstanceIds[i]
            )
          : equipped.find((e) => e.equippedSlot === i + 1);
        return (
          <div key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{echoLabel(bundle, echo)}</dd>
          </div>
        );
      })}
      {!loadout &&
        equipped
          .filter((e) => e.equippedSlot === undefined)
          .map((e) => (
            <div key={e.instanceId}>
              <dt className="text-muted-foreground">Equipped · unknown slot</dt>
              <dd>{echoLabel(bundle, e)}</dd>
            </div>
          ))}
    </dl>
  );
}

function SquadBottlenecks({
  bundle,
  issues,
  id,
  scenario,
}: {
  bundle: GameDataBundle;
  issues: Bottleneck[] | undefined;
  id: number;
  scenario: Search["scenario"];
}) {
  const { records } = useAccount();
  if (!issues) {
    return (
      <p>
        Squad bottlenecks unavailable. Check that every squad member has a
        complete build.
      </p>
    );
  }
  return issues.map((issue) => {
    const name =
      bundle.entities.resonators.find((r) => r.id === issue.resonator)?.entity
        .names.en || issue.resonator;
    const key = `${issue.resonator}-${issue.issue}`;
    if (issue.issue === "ER_SHORTFALL") {
      return issue.resonator === id ? null : (
        <p key={key}>
          {name} ER bottleneck · {number.format(issue.current)}% below{" "}
          {number.format(issue.target)}%
        </p>
      );
    }
    const weapon = records.weapons.find(
      (w) => w.instanceId === issue.instanceId
    );
    return (
      <p key={key}>
        Weapon bottleneck · {name} · {weaponLabel(bundle, weapon)} ·{" "}
        {signed.format(issue.deltaPct)}% {scenario} squad DPS
      </p>
    );
  });
}

function Stats({ sheet }: { sheet: BuildSheet }) {
  return (
    <dl className="mt-3 border-y py-2 text-sm tabular-nums">
      {Object.entries({
        HP: number.format(sheet.hp),
        ATK: number.format(sheet.atk),
        DEF: number.format(sheet.def),
        ER: percent.format(sheet.energyRegen),
        "Crit Rate": percent.format(sheet.critRate),
        "Crit DMG": percent.format(sheet.critDmg),
      }).map(([label, value]) => (
        <div className="flex flex-wrap justify-between gap-x-1" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface Props {
  account: string;
  bundle: GameDataBundle;
  patch: Patch;
  request: Search;
  requested: number[];
  support: boolean;
}

export function Results({
  account,
  bundle,
  patch,
  request,
  requested,
  support,
}: Props) {
  const registry = use(RegistryContext);
  const key = useId();
  const completed = useAtomValue(progress(key));
  const [answer, setAnswer] = useState<{
    account: string;
    request: Search;
    solution: Solution<Search> | null;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    runtime
      .runPromise(
        Effect.flatMap(Solver, (solver) =>
          solver.solve(
            key,
            patch,
            {
              account,
              requested,
              request,
              compare: true,
            },
            registry
          )
        ),
        { signal: controller.signal }
      )
      .then(
        (value) => setAnswer({ account, request, solution: value }),
        () => {
          if (!controller.signal.aborted) {
            setAnswer({ account, request, solution: null });
          }
        }
      );
    return () => controller.abort();
  }, [account, key, patch, registry, request, requested]);
  if (!answer || answer.request !== request || answer.account !== account) {
    return <p role="status">Searching… {completed ?? ""}</p>;
  }
  const { solution } = answer;
  if (!solution) {
    return (
      <p role="alert">
        Could not compare builds. Check the observed gear and try again.
      </p>
    );
  }
  const { result, comparison } = solution;
  switch (result.outcome) {
    case "unsupportedResonator":
      return (
        <p role="status">
          Unsupported Resonator. This patch has no search defaults.
        </p>
      );
    case "infeasible":
      return (
        <p role="status">
          Infeasible. No observed loadout meets these limits. Try lowering a
          floor or freeing gear.
        </p>
      );
    case "nothingFoundWithinShortlist":
      return (
        <p role="status">
          Nothing found within the shortlist. Other combinations may work.
        </p>
      );
    case "found":
      break;
    default:
      return <p role="alert">Unexpected search result.</p>;
  }
  if (!comparison) {
    return <p role="alert">Build stats unavailable.</p>;
  }
  const ownership = comparison.gaps.filter(
    (g) => g.path === "equippedBy" || g.path === "equippedSlot"
  );
  const gain = result.current?.dpsGainPct;
  const { current } = comparison;
  const metric = support ? "Stat-weight score" : `${request.scenario} DPS`;
  return (
    <section className="space-y-3 wrap-anywhere">
      <p role="status">
        {result.shortlistTruncated
          ? "Best within the shortlist. Other combinations were not searched."
          : "Full search complete."}
      </p>
      {!support && (
        <p className="font-medium">
          {metric} change ·{" "}
          {gain === null || gain === undefined
            ? "Unavailable"
            : `${signed.format(gain)}%`}
        </p>
      )}
      {!current && (
        <p>
          Current build unavailable. Check equipped weapon, Echo owners and
          slots.
        </p>
      )}
      {!!current?.erShortfall && (
        <p>
          ER bottleneck · {percent.format(current.energyRegen)} below{" "}
          {request.energyRegenFloorPct}%
        </p>
      )}
      {!!current?.critShortfall && (
        <p>
          Crit Rate bottleneck · {percent.format(current.critRate)} below{" "}
          {request.critRateFloorPct}%
        </p>
      )}
      <SquadBottlenecks
        bundle={bundle}
        id={request.resonatorId}
        issues={comparison.bottlenecks}
        scenario={request.scenario}
      />
      {comparison.missing.map((id) => (
        <p key={id}>
          Missing teammate build ·{" "}
          {bundle.entities.resonators.find((r) => r.id === id)?.entity.names
            .en || id}
        </p>
      ))}
      {ownership.length > 0 && (
        <details>
          <summary>Missing gear observations ({ownership.length})</summary>
          <ul>
            {ownership.map((g) => (
              <li key={JSON.stringify(g)}>
                {g.record.kind} {g.record.id} · {g.path}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="grid grid-cols-2 gap-3">
        <article className="bg-card rounded-lg border p-3">
          <h2 className="font-semibold">Current</h2>
          {!!current && !!result.current && (
            <>
              <p>
                {metric} ·{" "}
                {number.format(
                  support ? current.score : result.current.currentDps
                )}
              </p>
              <Stats sheet={current} />
            </>
          )}
          <Gear bundle={bundle} id={request.resonatorId} />
        </article>
        <article className="bg-card rounded-lg border p-3">
          <h2 className="font-semibold">Proposed</h2>
          <p>
            {metric} ·{" "}
            {number.format(
              support ? comparison.proposed.score : result.proposedDps
            )}
          </p>
          <Stats sheet={comparison.proposed} />
          <Gear
            bundle={bundle}
            id={request.resonatorId}
            loadout={result.loadout}
          />
        </article>
      </div>
    </section>
  );
}
