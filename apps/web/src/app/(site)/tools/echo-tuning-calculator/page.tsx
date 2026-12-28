import Link from "next/link";
import { appRoutes, calculator, cost, odds } from "@/app/routes";
import { percent, sample } from "@/workers/tuning-example";
import { EchoHero } from "../../echo";
import { Facts, productMetadata } from "../../product";
import { Calculator } from "./calculator";
import "./calculator.css";
export const metadata = productMetadata(
  calculator.path,
  "Echo Tuning Calculator: Substat Chances",
  "Enter a 5-star Echo and the substats you want. See your chance on the next tune and over all remaining slots, with the Tuners, Echo EXP and Shell Credits."
);

export default function Tuning() {
  return (
    <>
      <EchoHero art="hecate" page={calculator}>
        Enter a 5-star Echo and the substats you want. You see your chance to
        get them, and the Tuners, Echo EXP and Shell Credits you need.
      </EchoHero>
      <div className="site-width echo-body tuning">
        <noscript>Turn on JavaScript to change the example.</noscript>
        <Calculator />
        <section className="echo-grid">
          <div>
            <h2>Example: a +15 Echo without Crit</h2>
            <p>
              Your 5-star Echo is +15 and has three substats: ATK% 8.6%, Energy
              Regen 9.2% and Basic Attack DMG Bonus 7.9%. You want Crit. Rate or
              Crit. DMG.
            </p>
          </div>
          <Facts
            columns={["Result", "Next tune", "Both remaining slots"]}
            label="Example for a +15 Echo"
            rows={[
              [
                "Crit. Rate or Crit. DMG",
                percent.format(sample.nextTune.atLeastOne),
                percent.format(sample.allRemaining.atLeastOne),
              ],
              [
                "Crit. Rate and Crit. DMG",
                "Not possible",
                percent.format(sample.allRemaining.all),
              ],
              ["Tuners", "10", "20"],
              ["Echo EXP", "39,500", "103,000"],
              ["Shell Credits", "5,950", "14,300"],
            ]}
          />
          <div>
            <div className="chance-blocks" />
            <p>
              <strong>Next tune.</strong> 10 of the 13 substats are left, and
              you want 2 of them. 2 ÷ 10 = 20%.
            </p>
          </div>
          <div>
            <div className="chance-blocks remaining" />
            <p>
              <strong>Both remaining slots.</strong> The chance to miss twice is
              8/10 × 7/9 = 62.2%. The chance to get at least one is the rest,
              37.8%.
            </p>
          </div>
          <p>
            These chances are for the substat, not its value. A Crit. Rate roll
            is 8.1% or higher in 30% of cases. The chance that the next tune is
            such a roll is 1/10 × 30% = 3%.
          </p>
        </section>
        <section className="echo-grid">
          <h2>How the chance is calculated</h2>
          <div>
            <ol>
              <li>
                An Echo cannot have the same substat twice. Each substat it does
                not have yet is equally likely.
              </li>
              <li>
                The value of the new substat has its own chance. Kuro Games
                publishes these for 5-star Echoes.
              </li>
              <li>
                The calculator uses these rules to work out the exact chance for
                the next tune and for all remaining slots.
              </li>
            </ol>
            <p>
              The calculator covers 5-star Echoes only. We found no published
              chances for 4-star and 3-star Echoes. The costs are from patch
              4.0. We read Kuro’s notice on December 26, 2026.
            </p>
            <Link href={odds.path}>Every substat value and its chance</Link> ·{" "}
            <Link href={cost.path}>The cost of each step to +25</Link>
          </div>
        </section>
        <section className="tune-build">
          <h2>Does the new substat improve your build?</h2>
          <p>
            That depends on your Resonator and your other Echoes, so this
            calculator cannot tell you.
          </p>
          <Link href={appRoutes.builds} prefetch={false}>
            Compare builds from your Echoes
          </Link>
          <br />
          <Link href="/echo-optimizer">How the Echo optimizer works</Link>
        </section>
      </div>
    </>
  );
}
