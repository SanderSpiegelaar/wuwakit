// @effect-diagnostics unstableApiUsage:off
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import { Effect } from "effect";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { use, useEffect, useId, useState } from "react";
import { useAccount } from "@/account";
import type { Patch } from "@/game-data/cache";
import { runtime } from "@/lib/runtime";
import type { BuildSheet, Solution } from "@/workers/solver-client";
import { progress, Solver } from "@/workers/solver-client";
import type { Bottleneck } from "../../../../../../packages/shared-types/src/generated/Bottleneck";
import type { EchoItem } from "../../../../../../packages/shared-types/src/generated/EchoItem";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { Loadout } from "../../../../../../packages/shared-types/src/generated/Loadout";
import type { SolverRequest } from "../../../../../../packages/shared-types/src/generated/SolverRequest";
import type { WeaponItem } from "../../../../../../packages/shared-types/src/generated/WeaponItem";
import { DamageTable, RollQuality } from "./sections";
import { resonatorName, Swaps } from "./swaps";

type Search = Extract<SolverRequest, { kind: "search" }>;
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
});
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
    return "Empty";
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
        <dd>
          {!(loadout || weapon) &&
          records.weapons.every((w) => w.equippedBy !== undefined)
            ? "Not equipped"
            : weaponLabel(bundle, weapon)}
        </dd>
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
            <dd>
              {!(loadout || echo) &&
              records.echoes.some(
                (e) =>
                  e.equippedBy === undefined ||
                  (e.equippedBy === id && e.equippedSlot === undefined)
              )
                ? "Unknown"
                : echoLabel(bundle, echo)}
            </dd>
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

const stats = [
  ["HP", "hp", number],
  ["ATK", "atk", number],
  ["DEF", "def", number],
  ["Energy Regen", "energyRegen", percent],
  ["Crit. Rate", "critRate", percent],
  ["Crit. DMG", "critDmg", percent],
] as const;
function Stats({
  current,
  proposed,
}: {
  current: BuildSheet | null;
  proposed: BuildSheet;
}) {
  return (
    <DetailRow
      title="Stats"
      value={
        current
          ? `Crit. Rate ${percent.format(current.critRate)} to ${percent.format(proposed.critRate)}`
          : "New build"
      }
    >
      <table className="w-full table-fixed text-right">
        <thead>
          <tr>
            <th className="text-left">Stat</th>
            <th>Now</th>
            <th>New</th>
          </tr>
        </thead>
        <tbody>
          {stats.map(([label, key, format]) => (
            <tr key={key}>
              <th className="text-left font-normal">{label}</th>
              <td>{current ? format.format(current[key]) : "Unknown"}</td>
              <td className="text-foreground">
                {format.format(proposed[key])}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </DetailRow>
  );
}

function ComparisonNote({
  available,
  missingGain,
}: {
  available: boolean;
  missingGain: boolean;
}) {
  if (!available) {
    return (
      <p>
        No current comparison. Check the equipped weapon, Echo wearers and
        slots.
      </p>
    );
  }
  return missingGain ? <p>DPS change unavailable.</p> : null;
}

function Headline({
  support,
  gain,
  name,
  current,
}: {
  support: boolean;
  gain?: number | null;
  name: string;
  current: boolean;
}) {
  if (support) {
    return <h1>Stat-weight score for {name}</h1>;
  }
  if (!current || gain === null || gain === undefined) {
    return <h1>New build for {name}</h1>;
  }
  if (gain === 0) {
    return <h1>Same DPS for {name}</h1>;
  }
  if (gain < 0) {
    return (
      <h1>
        {gain > -0.1 ? "<0.1" : oneDecimal.format(-gain)}% less DPS for {name}
      </h1>
    );
  }
  const amount = gain < 0.1 ? "<0.1" : oneDecimal.format(gain);
  return (
    <h1 className="text-[1.75rem] min-[701px]:text-[2rem]">
      <span
        className="mb-3.5 -ml-1 block text-[min(5.75rem,var(--fit))] leading-[0.9] tracking-[-0.04em] [font-stretch:108%] min-[701px]:mb-5 min-[701px]:text-[min(8rem,var(--fit))] min-[1101px]:text-[min(9.25rem,var(--fit))]"
        style={
          { "--fit": `${146 / (amount.length + 1)}cqi` } as React.CSSProperties
        }
      >
        {amount}
        <small className="ml-1 align-[0.62em] text-[0.5em] tracking-[-0.02em]">
          %
        </small>
      </span>{" "}
      more DPS for {name} with gear you own
    </h1>
  );
}

function Bars({
  now,
  next,
  support,
}: {
  now?: number;
  next: number;
  support: boolean;
}) {
  const max = Math.max(now ?? 0, next);
  return (
    <div className="mt-6 grid gap-2 font-semibold">
      {(
        [
          ["Now", now],
          ["New", next],
        ] as const
      ).map(([label, value]) => (
        <div
          className={`flex min-h-[52px] min-w-fit flex-wrap items-center justify-between gap-x-3 rounded-md border-[1.5px] border-current px-4 ${label === "New" ? "bg-primary-foreground text-primary" : ""}`}
          key={label}
          style={{
            width:
              value !== undefined && value >= 0 && max > 0
                ? `${(value / max) * 100}%`
                : undefined,
          }}
        >
          <span>{label}</span>
          <span>
            {value === undefined
              ? "Unknown"
              : `${(support ? number : whole).format(value)} ${support ? "points" : "DPS"}`}
          </span>
        </div>
      ))}
    </div>
  );
}

interface Props {
  account: string;
  bundle: GameDataBundle;
  bundleUrl?: string;
  details: ReactNode;
  message?: [string, string];
  name: string;
  patch: Patch;
  picker: ReactNode;
  request: Search;
  requested: number[];
  settings: ReactNode;
  support: boolean;
}

function useSearch(
  {
    account,
    patch,
    request,
    requested,
  }: Pick<Props, "account" | "patch" | "request" | "requested">,
  enabled: boolean
) {
  const registry = use(RegistryContext);
  const key = useId();
  const completed = useAtomValue(progress(key));
  const [answer, setAnswer] = useState<{
    account: string;
    request: Search;
    solution: Solution<Search> | null;
  }>();

  useEffect(() => {
    if (!enabled) {
      return;
    }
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
  }, [enabled, account, key, patch, registry, request, requested]);
  return { answer, completed };
}

export function Results({
  details,
  message,
  name,
  picker,
  settings,
  bundleUrl,
  account,
  bundle,
  patch,
  request,
  requested,
  support,
}: Props) {
  const { answer, completed } = useSearch(
    { account, patch, request, requested },
    !message
  );
  function state(title: string, description: string, alert = false) {
    return (
      <PageGrid
        answer={
          <AnswerPanel>
            {picker}
            <h1>{title}</h1>
            <p
              className="text-muted-foreground"
              role={alert ? "alert" : "status"}
            >
              {description}
            </p>
            {details}
          </AnswerPanel>
        }
        className="mt-6"
      >
        <h2 className="mb-5">Search settings</h2>
        <div key="rows">{settings}</div>
      </PageGrid>
    );
  }
  if (message) {
    return state(...message, message[0] === "Check the minimum");
  }
  if (!answer || answer.request !== request || answer.account !== account) {
    return state(
      "Searching",
      `We’re comparing builds for ${name} without changing your gear. ${completed ?? ""}`
    );
  }
  const { solution } = answer;
  if (!solution) {
    return state(
      "We couldn’t compare builds",
      "Check your gear and try again. Your gear hasn’t changed.",
      true
    );
  }
  const { result, comparison } = solution;
  switch (result.outcome) {
    case "unsupportedResonator":
      return state(
        "Builds unavailable",
        "We can’t compare builds for this Resonator yet. Choose another."
      );
    case "infeasible":
      return state(
        "No build found",
        "We checked every combination allowed by your settings. Try lowering a minimum or freeing gear."
      );
    case "nothingFoundWithinShortlist":
      return state(
        "No build found",
        "No build on the shortlist met your limits. We didn’t check every combination, so another build may fit."
      );
    case "found":
      break;
    default:
      return state(
        "We couldn’t compare builds",
        "The search didn’t return a usable result.",
        true
      );
  }
  if (!comparison) {
    return state(
      "Stats unavailable",
      "We found a build but couldn’t calculate its stats.",
      true
    );
  }
  const { current, proposed, missing, bottlenecks, gaps, rolls } = comparison;
  const scenario = bundle.scenarios.find((s) => s.id === request.scenario);
  const now = support ? current?.score : result.current?.currentDps;
  const next = support ? proposed.score : result.proposedDps;
  return (
    <PageGrid
      answer={
        <AnswerPanel amber className="@container">
          {picker}
          <Headline
            current={!!current}
            gain={result.current?.dpsGainPct}
            name={name}
            support={support}
          />
          <p className="text-muted-foreground" role="status">
            Estimate. Not yet checked in the game.
          </p>
          <ComparisonNote
            available={!!current && now !== undefined}
            missingGain={!support && result.current?.dpsGainPct === null}
          />
          <details className="group">
            <summary className="flex min-h-11 list-none items-center gap-2 font-medium underline underline-offset-4">
              Scenario · {request.scenario}
              <ChevronDown
                aria-hidden
                className="size-5 shrink-0 group-open:rotate-180"
              />
            </summary>
            {scenario && (
              <p className="text-muted-foreground">
                {scenario.resonatorIds
                  .map((id) => resonatorName(bundle, id))
                  .join(", ")}{" "}
                · {scenario.durationSeconds} seconds
              </p>
            )}
          </details>
          <Bars next={next} now={now} support={support} />
        </AnswerPanel>
      }
      className="mt-6"
    >
      <Swaps bundle={bundle} bundleUrl={bundleUrl} loadout={result.loadout} />
      {!!result.shortlistTruncated && (
        <p className="mt-3">
          Best build we checked. Other combinations may be better.
        </p>
      )}
      {(missing.length > 0 || gaps.length > 0 || !bottlenecks) && (
        <p className="text-warning mt-3">
          Missing gear or teammate details limit this comparison.
        </p>
      )}
      {details}
      <div className="mt-8" key="rows">
        <Stats current={current} proposed={proposed} />
        <DetailRow
          title="Full build"
          value={`1 weapon, ${result.loadout.echoInstanceIds.filter(Boolean).length} Echoes`}
        >
          <div className="grid gap-5 sm:grid-cols-2">
            <article>
              <h3 className="text-foreground">Now</h3>
              <Gear bundle={bundle} id={request.resonatorId} />
            </article>
            <article>
              <h3 className="text-foreground">New</h3>
              <Gear
                bundle={bundle}
                id={request.resonatorId}
                loadout={result.loadout}
              />
            </article>
          </div>
        </DetailRow>
        {settings}
        <Checks bundle={bundle} comparison={comparison} request={request} />
        <DetailRow title="How we calculate this">
          <p>
            WuWaKit looks for the highest{" "}
            {support ? "stat-weight score" : "DPS"} for {name} within your
            limits. The estimate includes every change shown.
          </p>
          <p>
            {result.shortlistTruncated
              ? "We searched a shortlist of gear."
              : "We checked every combination allowed by your settings."}
          </p>
        </DetailRow>
        <RollQuality
          bundle={bundle}
          rolls={rolls}
          slots={result.loadout.echoInstanceIds}
        />
        <DamageTable
          bundle={bundle}
          current={current}
          proposed={proposed}
          support={support}
        />
      </div>
    </PageGrid>
  );
}
function Checks({
  bundle,
  comparison,
  request,
}: {
  bundle: GameDataBundle;
  comparison: NonNullable<Solution<Search>["comparison"]>;
  request: Search;
}) {
  const { current, missing, bottlenecks, gaps } = comparison;
  const issues =
    !bottlenecks ||
    bottlenecks.length > 0 ||
    current?.erShortfall ||
    current?.critShortfall;
  return (
    <>
      {!!issues && (
        <DetailRow
          title="Bottlenecks"
          value={
            bottlenecks ? "Check stats and weapons" : "Squad check unavailable"
          }
        >
          {!!current?.erShortfall && (
            <p>
              Energy Regen bottleneck · {percent.format(current.energyRegen)}{" "}
              below {request.energyRegenFloorPct}%
            </p>
          )}
          {!!current?.critShortfall && (
            <p>
              Crit. Rate bottleneck · {percent.format(current.critRate)} below{" "}
              {request.critRateFloorPct}%
            </p>
          )}
          <SquadBottlenecks
            bundle={bundle}
            id={request.resonatorId}
            issues={bottlenecks}
            scenario={request.scenario}
          />
        </DetailRow>
      )}
      {missing.length > 0 && (
        <DetailRow title="Missing teammate builds" value={missing.length}>
          {missing.map((id) => (
            <p key={id}>{resonatorName(bundle, id)}</p>
          ))}
        </DetailRow>
      )}
      {gaps.length > 0 && (
        <DetailRow title="Missing gear observations" value={gaps.length}>
          <ul>
            {gaps.map((g) => (
              <li key={g.record.kind + g.record.id + g.path}>
                {g.record.kind} {g.record.id} · {g.path}
              </li>
            ))}
          </ul>
        </DetailRow>
      )}
    </>
  );
}
