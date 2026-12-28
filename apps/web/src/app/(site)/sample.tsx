import { percent, sample } from "@/workers/tuning-example";
import { Tag } from "./components";
import { CalculatorLink } from "./echo";
import "./sample.css";

export function SampleOdds() {
  return (
    <div className="sample-odds">
      {(
        [
          ["Next tune", sample.nextTune],
          ["Both remaining slots", sample.allRemaining],
        ] as const
      ).map(([label, plan]) => (
        <div key={label}>
          {label}
          <strong>{percent.format(plan.atLeastOne)}</strong>
          <meter aria-label={label} value={plan.atLeastOne} />
        </div>
      ))}
    </div>
  );
}
export function RollStrip() {
  return (
    <span aria-hidden className="echo-rolls">
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
export function HomeSample() {
  return (
    <section className="site-width echo-body home-tune">
      <div className="echo-grid">
        <h2>
          Know your chance
          <br /> before you tune
        </h2>
        <p>
          A fully tuned 5-star Echo has a <strong>12.8%</strong> chance to have
          both Crit. Rate and Crit. DMG.
        </p>
      </div>
      <div className="sample-board">
        <div className="sample-art">
          <Tag tone="Sample" />
          <div>
            <h3>Hecate</h3>5-star, +15, 3 of 5 slots tuned
          </div>
        </div>
        <div className="sample-stats">
          <strong>Substats you want</strong> <span>Crit. Rate</span>{" "}
          <span>Crit. DMG</span>
          <RollStrip />
          <div className="sample-labels">
            {[
              ["ATK%", "8.6%"],
              ["Energy Regen", "9.2%"],
              ["Basic Attack", "7.9%"],
              ["Slot 4", "Opens at +20"],
              ["Slot 5", "Opens at +25"],
            ].map(([stat, value]) => (
              <div key={stat}>
                <strong>{stat}</strong>
                <br />
                {value}
              </div>
            ))}
          </div>
          <p>
            A taller bar means a higher roll among its published values. A
            hollow bar marks a closed slot.
          </p>
        </div>
        <div className="sample-answer">
          <strong>Chance of Crit. Rate or Crit. DMG</strong>
          <SampleOdds />
          <CalculatorLink />
        </div>
      </div>
    </section>
  );
}
