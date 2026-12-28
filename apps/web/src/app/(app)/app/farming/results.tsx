import { DetailRow } from "@workspace/ui/components/page-grid";
import type { GameDataBundle } from "../../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { MaterialBalance } from "../../../../../../../packages/shared-types/src/generated/MaterialBalance";
import type { UpgradeTarget } from "../../../../../../../packages/shared-types/src/generated/UpgradeTarget";
import type { WaveplateEstimate } from "../../../../../../../packages/shared-types/src/generated/WaveplateEstimate";
import type { WaveplatePlan } from "../../../../../../../packages/shared-types/src/generated/WaveplatePlan";
import type { WaveplateUpgrade } from "../../../../../../../packages/shared-types/src/generated/WaveplateUpgrade";

const percent = new Intl.NumberFormat("en-US", {
  maximumSignificantDigits: 3,
  signDisplay: "exceptZero",
});
const columns = {
  normal: "Basic Attack",
  skill: "Resonance Skill",
  circuit: "Forte Circuit",
  liberation: "Resonance Liberation",
  intro: "Intro Skill",
};
const domains: Record<string, string> = {
  "145000105": "Sword",
  "145000205": "Pistols",
  "145000305": "Rectifier",
  "145000405": "Broadblade",
  "145000505": "Gauntlets",
};

export function step(action: UpgradeTarget, bundle: GameDataBundle) {
  switch (action.kind) {
    case "forte":
      return `${columns[action.forte]} to level ${action.toLevel}`;
    case "minor_node":
      return `Stat node ${action.nodeIndex + 1}`;
    case "inherent_skill":
      return `Inherent Skill ${action.skillIndex + 1}`;
    case "resonator_level":
      return `Level ${action.toLevel}`;
    case "resonator_ascension":
      return `Ascension ${action.toAscension}`;
    case "weapon_level":
    case "weapon_ascension": {
      const weapon =
        bundle.entities.weapons.find((w) => w.id === action.weaponId)?.entity
          .names.en ?? "Weapon";
      return action.kind === "weapon_level"
        ? `${weapon} to level ${action.toLevel}`
        : `${weapon} to ascension ${action.toAscension}`;
    }
    default:
      return "Unknown upgrade";
  }
}
function actionName(bundle: GameDataBundle, id: number, action: UpgradeTarget) {
  const name = bundle.entities.resonators.find((r) => r.id === id)?.entity.names
    .en;
  return `${name} · ${step(action, bundle)}`;
}
function runs(values: Record<number, number>) {
  return Object.entries(values)
    .map(
      ([id, count]) =>
        `${count} × ${domains[id] ? `${domains[id]} Forgery Challenge` : `Activity ${id}`}`
    )
    .join(", ");
}
function materials(bundle: GameDataBundle, items: MaterialBalance[]) {
  return items
    .map(
      ({ itemId, quantity }) =>
        `${quantity.toLocaleString("en-US")} ${bundle.entities.items.find((i) => i.id === itemId)?.entity.names.en ?? `item #${itemId}`}`
    )
    .join(", ");
}
function reason(bundle: GameDataBundle, { cost }: WaveplateEstimate) {
  if (cost.kind === "estimated") {
    return "No starting DPS to compare.";
  }
  const missing = [materials(bundle, cost.missingYields)];
  if (cost.missingExp) {
    missing.push(
      `${cost.missingExp[1].toLocaleString("en-US")} ${cost.missingExp[0]} EXP`
    );
  }
  return `No drop rates for ${missing.filter(Boolean).join(", ")}.`;
}
function Bill({
  bundle,
  upgrade,
}: {
  bundle: GameDataBundle;
  upgrade: WaveplateUpgrade;
}) {
  const { estimate, deterministic, gainPct } = upgrade;
  const { cost, requirements, alsoNeeded } = estimate;
  return (
    <div className="text-muted-foreground mt-1 space-y-1 text-[0.9375rem]">
      {gainPct === null ? (
        <p>No starting DPS to compare.</p>
      ) : (
        <p>
          {deterministic ? "Certain" : "Estimated"} gain ·{" "}
          {percent.format(gainPct)}% squad DPS
        </p>
      )}
      {cost.kind === "estimated" ? (
        <p>Estimated cost · {cost.waveplates} Waveplates</p>
      ) : (
        <p>{reason(bundle, estimate)}</p>
      )}
      {cost.kind === "estimated" && !!cost.waveplates && (
        <p>{runs(estimate.runs)}</p>
      )}
      {!!requirements.length && (
        <p>Materials before balances · {materials(bundle, requirements)}</p>
      )}
      {!!alsoNeeded.length && (
        <p>
          Also needed at no Waveplate cost · {materials(bundle, alsoNeeded)}
        </p>
      )}
    </div>
  );
}
interface Props {
  bundle: GameDataBundle;
  plan: WaveplatePlan;
}
export function Ranking({ bundle, plan }: Props) {
  const { free, ranked, unranked, blocked } = plan.upgrades;
  const best = plan.ranking[0]?.dpsGainPer60Wp ?? 0;
  function row(u: WaveplateUpgrade) {
    const name = actionName(bundle, u.resonatorId, u.action);
    return (
      <li className="py-4" key={name}>
        <strong>{name}</strong>
        <Bill bundle={bundle} upgrade={u} />
      </li>
    );
  }
  return (
    <>
      {!!free.length && (
        <section className="mb-6">
          <h2>No Waveplates needed</h2>
          <ul className="divide-y">{free.map(row)}</ul>
        </section>
      )}
      <h2>Squad DPS per 60 Waveplates</h2>
      {ranked.length ? (
        <ol className="divide-y">
          {plan.ranking.map((r) => {
            const u = ranked[r.rank - 1];
            if (!u) {
              return null;
            }
            return (
              <li className="py-5" key={r.rank}>
                <div className="flex flex-wrap justify-between gap-2 font-semibold">
                  <span>
                    {r.rank}. {actionName(bundle, u.resonatorId, r.action)}
                  </span>
                  <span className="text-primary">
                    {percent.format(r.dpsGainPer60Wp)}%
                  </span>
                </div>
                <div
                  aria-hidden
                  className="bg-muted my-3 h-2 overflow-hidden rounded-full"
                >
                  <div
                    className="bg-primary h-full rounded-full"
                    style={{
                      width:
                        best > 0
                          ? `${(Math.max(0, r.dpsGainPer60Wp) / best) * 100}%`
                          : "0%",
                    }}
                  />
                </div>
                <Bill bundle={bundle} upgrade={u} />
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="my-4">
          No upgrades with a known Waveplate cost to compare.
        </p>
      )}
      {!!unranked.length && (
        <DetailRow title="Missing data" value={unranked.length}>
          <ul className="divide-y">{unranked.map(row)}</ul>
        </DetailRow>
      )}
      {!!blocked.length && (
        <DetailRow title="Locked upgrades" value={blocked.length}>
          <p>Reach the previous level, ascension or skill node first.</p>
          <ul className="mt-3 space-y-2">
            {blocked.map(([id, a]) => {
              const name = actionName(bundle, id, a);
              return <li key={name}>{name}</li>;
            })}
          </ul>
        </DetailRow>
      )}
    </>
  );
}
export function Calendar({ bundle, plan }: Props) {
  const { budget, activities, unassigned } = plan;
  return (
    <section className="mt-8">
      <h2>Day by day</h2>
      <p className="text-muted-foreground my-3">
        Estimated Waveplates. Only upgrades that raise squad DPS are planned. An
        upgrade can take several days.
      </p>
      <ol className="divide-y">
        {Array.from({ length: budget.days }, (_, index) => {
          const day = index + 1;
          return (
            <li className="py-4" key={day}>
              <div className="mb-2 flex flex-wrap justify-between gap-2">
                <strong>Day {day}</strong>
                <span>
                  {unassigned[day] ?? budget.waveplatesPerDay} unassigned
                </span>
              </div>
              {budget.schedule.map((row, i) => {
                const farm = activities[i];
                if (!farm || row.day !== day) {
                  return null;
                }
                const name = actionName(bundle, farm.resonatorId, row.action);
                return (
                  <div className="mb-2" key={name}>
                    <p>{name}</p>
                    <p className="text-muted-foreground text-sm">
                      {row.waveplates} Waveplates{" "}
                      {row.waveplates > 0 && `· ${runs(farm.runs)}`}
                    </p>
                  </div>
                );
              })}
            </li>
          );
        })}
      </ol>
      {plan.unavailable.map(([id, a, e]) => (
        <p key={actionName(bundle, id, a)}>
          {actionName(bundle, id, a)} can’t be scheduled after earlier spending.{" "}
          {reason(bundle, e)}
        </p>
      ))}
    </section>
  );
}

export function Sources({ bundle }: { bundle: GameDataBundle }) {
  const sources = new Set<string>();
  for (const y of bundle.yields) {
    for (const drop of y.drops) {
      const source =
        drop.source === "data_gathering"
          ? "Data Gathering community · Sword Forgery Challenge"
          : drop.source;
      sources.add(
        `${source} · ${y.sampleSize} runs · patches ${y.patch} · SOL3 Phase ${y.sol3Phase}`
      );
    }
  }
  return (
    <div className="text-muted-foreground mt-6 space-y-2 text-sm">
      <h3 className="text-foreground font-semibold">Drop estimates</h3>
      {Array.from(sources, (s) => (
        <p key={s}>{s}</p>
      ))}
      {bundle.yields.some((y) =>
        y.drops.some((d) => d.source === "data_gathering")
      ) && (
        <p>
          One historical sample covers all five original weapon families. We
          assume the other four drop at the Sword rate. Today’s drops may
          differ.
        </p>
      )}
      {!sources.size && <p>No drop samples in this patch.</p>}
    </div>
  );
}
