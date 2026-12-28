import { DetailRow } from "@workspace/ui/components/page-grid";
import Link from "next/link";
import type { EchoRolls } from "../../../../../../packages/shared-types/src/generated/EchoRolls";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { SkillDamage } from "../../../../../../packages/shared-types/src/generated/SkillDamage";
import type { BuildSheet } from "../../../workers/solver-client";
import { appRoutes } from "../../routes";
import { damageRows, damageShare } from "./breakdown";
import type { RollRow } from "./rolls";
import { rollGroups, rollSummary, summaryText } from "./rolls";
import { resonatorName } from "./swaps";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const shareFormat = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});

function RollBar({ row }: { row: RollRow }) {
  const crit = row.key === "crit_rate" || row.key === "crit_dmg";
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden
        className="bg-secondary h-2.5 min-w-8 flex-1 overflow-hidden rounded-full"
      >
        {row.tier ? (
          <span
            className={`block h-full ${crit ? "bg-primary rounded-[1px]" : "bg-mark rounded-full"}`}
            style={{
              width: `${(row.tier.position / row.tier.total) * 100}%`,
            }}
          />
        ) : (
          <span
            className="border-warning block h-full w-full rounded-full border"
            style={{
              backgroundImage:
                "repeating-linear-gradient(135deg, var(--color-warning) 0 3px, transparent 3px 7px)",
            }}
          />
        )}
      </span>
      <span
        className={`min-w-14 shrink-0 text-right ${row.tier ? "text-foreground" : "text-warning"}`}
      >
        {row.label}
      </span>
    </div>
  );
}

export function RollQuality({
  bundle,
  rolls,
  slots,
}: {
  bundle: GameDataBundle;
  slots: (string | null)[];
  rolls?: EchoRolls[];
}) {
  const groups = rollGroups(bundle, rolls, slots);
  const summary = rollSummary(groups);
  return (
    <DetailRow title="Roll quality" value="Open table">
      <p>
        Compare how many known rolls fall in the upper half of their possible
        values.
      </p>
      <p className="text-foreground mt-2">{summaryText(summary)}</p>
      {summary.unknown > 0 ? (
        <p className="text-warning mt-2">
          Unknown substat · Unread rolls don’t count toward the summary.{" "}
          <Link
            className="underline underline-offset-4"
            href={appRoutes.echoes}
          >
            Check Echo
          </Link>
        </p>
      ) : null}
      {groups.length === 0 ? (
        <p className="mt-3">No proposed Echoes.</p>
      ) : (
        <table className="mt-4 w-full table-fixed text-left text-sm">
          <colgroup>
            <col className="w-[36%]" />
            <col className="w-[20%]" />
            <col className="w-[44%]" />
          </colgroup>
          <thead>
            <tr>
              <th className="text-muted-foreground font-normal" scope="col">
                Substat
              </th>
              <th
                className="text-muted-foreground text-right font-normal"
                scope="col"
              >
                Value
              </th>
              <th
                className="text-muted-foreground pl-2 font-normal"
                scope="col"
              >
                Roll
              </th>
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group.instanceId}>
              <tr>
                <th
                  className="text-foreground border-b pt-4 pb-1.5 text-left font-semibold"
                  colSpan={3}
                  scope="rowgroup"
                >
                  <span className="text-muted-foreground font-normal">
                    {group.slot} ·{" "}
                  </span>
                  {group.name}
                </th>
              </tr>
              {group.rows.length === 0 ? (
                <tr>
                  <td className="text-muted-foreground py-2" colSpan={3}>
                    None
                  </td>
                </tr>
              ) : (
                group.rows.map((row) => (
                  <tr className="border-b" key={row.key}>
                    <th
                      className="text-foreground py-2 pr-2 align-middle font-normal"
                      scope="row"
                    >
                      {row.name}
                    </th>
                    <td className="py-2 text-right align-middle">
                      {row.value}
                    </td>
                    <td className="py-2 pl-2 align-middle">
                      <RollBar row={row} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          ))}
        </table>
      )}
    </DetailRow>
  );
}

function Share({
  now,
  skill,
  sheet,
}: {
  now: boolean;
  skill?: SkillDamage;
  sheet: BuildSheet;
}) {
  const share = skill ? damageShare(skill, sheet) : 0;
  const width = Math.max(0, Math.min(100, share * 100));
  return (
    <div className="flex min-w-0 flex-col items-end gap-1">
      <span className="text-foreground">{shareFormat.format(share)}</span>
      <span
        aria-hidden
        className="bg-secondary h-2 w-full max-w-40 overflow-hidden rounded-full"
      >
        <span
          className={`block h-full rounded-full ${now ? "bg-mark" : "bg-primary"}`}
          style={{ width: `${width}%` }}
        />
      </span>
      {skill ? (
        <span className="text-muted-foreground text-xs">
          {number.format(skill.damage)} damage
        </span>
      ) : null}
    </div>
  );
}

function totals(bundle: GameDataBundle, sheet: BuildSheet, support: boolean) {
  return sheet.resonators
    .map((row) => {
      const value = support
        ? `${number.format(row.damage)} damage`
        : `${whole.format(row.dps)} DPS`;
      return `${resonatorName(bundle, row.resonatorId)} ${value}`;
    })
    .join(" · ");
}

export function DamageTable({
  bundle,
  current,
  proposed,
  support,
}: {
  bundle: GameDataBundle;
  current: BuildSheet | null;
  proposed: BuildSheet;
  support: boolean;
}) {
  const rows = damageRows(current, proposed);
  const names = new Set(rows.map((row) => row.resonatorId));
  return (
    <DetailRow
      title={support ? "Where damage comes from" : "Where DPS comes from"}
      value="Open table"
    >
      <p>The table shows how much each attack type contributes.</p>
      {proposed.resonators.length > 0 && (
        <div className="text-foreground mt-3 space-y-1">
          {current ? (
            <p>
              <span className="text-muted-foreground">Now · </span>
              {totals(bundle, current, support)}
            </p>
          ) : null}
          <p>
            <span className="text-muted-foreground">New · </span>
            {totals(bundle, proposed, support)}
          </p>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="mt-3">No damage in this scenario.</p>
      ) : (
        <table className="mt-4 w-full table-fixed text-left text-sm">
          <colgroup>
            <col className={current ? "w-[36%]" : "w-[42%]"} />
            {current ? <col className="w-[32%]" /> : null}
            <col className={current ? "w-[32%]" : "w-[58%]"} />
          </colgroup>
          <thead>
            <tr>
              <th className="text-muted-foreground font-normal" scope="col">
                Attack type
              </th>
              {current ? (
                <th
                  className="text-muted-foreground text-right font-normal"
                  scope="col"
                >
                  Now
                </th>
              ) : null}
              <th
                className="text-muted-foreground text-right font-normal"
                scope="col"
              >
                New
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th
                  className="text-foreground py-2 pr-2 align-top font-normal"
                  scope="row"
                >
                  {names.size > 1 ? (
                    <span className="text-muted-foreground block text-xs">
                      {resonatorName(bundle, row.resonatorId)}
                    </span>
                  ) : null}
                  {row.label}
                </th>
                {current ? (
                  <td className="py-2 pl-2 align-top">
                    <Share now sheet={current} skill={row.now} />
                  </td>
                ) : null}
                <td className="py-2 pl-2 align-top">
                  <Share now={false} sheet={proposed} skill={row.next} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </DetailRow>
  );
}
