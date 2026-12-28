import { DetailRow } from "@workspace/ui/components/page-grid";
import type { GameDataBundle } from "../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { SkillDamage } from "../../../../../../packages/shared-types/src/generated/SkillDamage";
import type { BuildSheet } from "../../../workers/solver-client";
import { damageRows, damageShare } from "./breakdown";
import { resonatorName } from "./swaps";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const shareFormat = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});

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
          <p>
            <span className="text-muted-foreground">New · </span>
            {totals(bundle, proposed, support)}
          </p>
          {current ? (
            <p>
              <span className="text-muted-foreground">Now · </span>
              {totals(bundle, current, support)}
            </p>
          ) : null}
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
