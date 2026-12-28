import Link from "next/link";
import type { ReactNode } from "react";
import { cost, odds } from "@/app/routes";
import { CalculatorLink, EchoHero } from "../../echo";
import { Facts, productMetadata } from "../../product";

import { advanced, medium, premium, saveAdvanced, savePremium } from "../data";
import "./cost.css";
export const metadata = productMetadata(
  cost.path,
  "Wuthering Waves Echo EXP and Tuner Cost to +25",
  "A 5-star Echo needs 142,600 Echo EXP, 50 Tuners and 24,260 Shell Credits to reach +25 with 5 substats. See each step and what stopping early saves."
);

const steps = [
  "Step",
  "Slot that opens",
  "Echo EXP",
  "Tuners",
  "Shell Credits",
];
const savings = [
  "Stop at",
  "EXP spent",
  "EXP not spent",
  "Tuners not spent",
  "Shell Credits not spent",
];
function Costs({
  label,
  rows,
  columns = steps,
}: {
  label: string;
  rows: [string, ...ReactNode[]][];
  columns?: string[];
}) {
  return (
    <div className="cost-table">
      <p>Scroll to see all costs →</p>
      <Facts columns={columns} label={label} rows={rows} />
    </div>
  );
}
export default function Cost() {
  return (
    <>
      <EchoHero art="rustfire" page={cost}>
        A 5-star Echo needs 142,600 Echo EXP, 50 Tuners and 24,260 Shell Credits
        to reach +25 with all five substats. The last five levels alone take
        63,500 Echo EXP, or 45% of the total.
      </EchoHero>
      <div className="site-width echo-body">
        <section>
          <h2>5-star Echo: cost of each step</h2>
          <p>
            A slot opens every 5 levels. Each row includes the levels and one
            tune.
          </p>
          <div className="cost-wide">
            <Facts
              columns={steps}
              label="5-star costs"
              rows={premium.map(([step, slot, exp, tuners, credits]) => [
                step,
                slot,
                <div className="exp-bar" key={step}>
                  {step !== "Total" && (
                    <meter
                      aria-label={step}
                      max={63_500}
                      value={Number(exp.replace(",", ""))}
                    />
                  )}
                  {step === "Total" && <span />}
                  {exp}
                </div>,
                tuners,
                credits,
              ])}
            />
          </div>
          <div className="echo-grid">
            <p>
              One tune costs 10 Premium Tuners and 2,000 Shell Credits.
              Levelling costs 1 Shell Credit for every 10 Echo EXP.
            </p>
            <p>
              Levels and tunes are separate. You can level an Echo and leave its
              slots empty, then tune them later. An Echo that is already +25
              needs no more Echo EXP for its empty slots.
            </p>
          </div>
        </section>
        <section>
          <h2>What you save when you stop early</h2>
          <p>
            Stop at a level with every open slot tuned, and you do not spend the
            rest:
          </p>
          <Costs
            columns={savings}
            label="5-star savings"
            rows={savePremium.map(([level, spent, ...saved]) => [
              level,
              <div className="exp-bar" key={level}>
                <meter
                  aria-label="EXP spent"
                  max={142_600}
                  value={Number(spent.replace(",", ""))}
                />
                {spent}
              </div>,
              ...saved,
            ])}
          />
          <p>
            To see your chance before you pay for the next step, enter your Echo
            in the calculator.
          </p>
          <CalculatorLink />
        </section>
        <section>
          <h2>4-star Echo: cost to +20</h2>
          <p>
            A 4-star Echo stops at +20 and has four slots. One tune costs 10
            Advanced Tuners and 1,000 Shell Credits.
          </p>
          <div className="echo-grid">
            <Costs label="4-star costs" rows={advanced} />
            <Costs
              columns={savings}
              label="4-star savings"
              rows={saveAdvanced}
            />
          </div>
        </section>
        <section className="echo-grid">
          <div>
            <h2>3-star Echo: cost to +15</h2>
            <p>
              A 3-star Echo stops at +15 and has three slots. One tune costs 10
              Medium Tuners and 500 Shell Credits.
            </p>
          </div>
          <div>
            <Costs label="3-star costs" rows={medium} />
            <p>A 2-star Echo stops at +10 and has no substat slots.</p>
          </div>
        </section>
        <section className="echo-grid echo-rule">
          <h2>Source</h2>
          <div>
            The costs come from the game files of patch 4.0, compiled by
            Arikatsu. We saw the Shell Credit price of Echo EXP in the game on
            December 26, 2026. The totals assume a new Echo at +0 with no EXP.
            <p>
              What can a tune give you? See{" "}
              <Link href={odds.path}>every substat value and its chance</Link>.
            </p>
          </div>
        </section>
      </div>
    </>
  );
}
