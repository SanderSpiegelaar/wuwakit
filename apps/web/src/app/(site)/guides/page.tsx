import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { cost, guides, imports, odds } from "@/app/routes";
import { Callout, Tag } from "../components";
import { EchoHero } from "../echo";
import { Facts, productMetadata } from "../product";
import { chance, premium, tiers } from "./data";
import "./guides.css";

export const metadata = productMetadata(
  guides.path,
  "Wuthering Waves Echo Guides: Odds, Costs, Import",
  "Look up the chance of every 5-star Echo substat value, the cost of each step to +25, and how to bring your Echoes into WuWaKit from any platform."
);
export default function Guides() {
  return (
    <>
      <EchoHero art="phoebe" page={guides} title="Wuthering Waves Echo guides">
        Look up what an Echo tune can give you and what it costs.
      </EchoHero>
      <div className="site-width echo-body guide-list">
        <section className="echo-grid">
          <div>
            <h2>{odds.label}</h2>
            <p>
              All 13 substats of a 5-star Echo, with every value and its
              published chance. It also shows how the odds change with each
              slot.
            </p>
            <Link href={odds.path}>
              See the odds <ArrowRight />
            </Link>
          </div>
          <div>
            <strong>Crit. Rate</strong>
            <div className="crit-preview">
              {tiers("crit_rate").map(({ weight, label }) => (
                <div key={label}>
                  <div
                    className="odds-bar"
                    style={{ height: `calc(${weight} * var(--graph-height))` }}
                    title={chance.format(weight)}
                  />
                  {label}
                  <span className="sr-only">
                    {" "}
                    chance {chance.format(weight)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
        <section className="echo-grid">
          <div>
            <h2>Echo tuning cost</h2>
            <p>
              The Echo EXP, Tuners and Shell Credits for each step to +25, and
              what you do not spend when you stop early.
            </p>
            <Link href={cost.path}>
              See the costs <ArrowRight />
            </Link>
          </div>
          <div>
            <strong>Echo EXP</strong>
            {premium.slice(0, -1).map(([step, , exp]) => (
              <div className="exp-preview" key={step}>
                {step}
                <meter
                  aria-label={step}
                  max={63_500}
                  value={Number(exp.replace(",", ""))}
                />
                <span>{exp}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="echo-grid">
          <div>
            <h2>{imports.label}</h2>
            <p>
              Which import fits PC, phone or console, what each one can read,
              and which ones are ready.
            </p>
            <Link href={imports.path}>
              Compare the imports <ArrowRight />
            </Link>
          </div>
          <div>
            <Facts
              columns={["Import", "You play on", "Status"]}
              label="Imports"
              rows={[
                ["JSON file", "Any platform", "Available"],
                [
                  "Windows scanner",
                  "Windows PC",
                  <Tag key="scanner" tone="Planned" />,
                ],
                [
                  "Build card",
                  "Phone or console",
                  <Tag key="card" tone="Planned" />,
                ],
              ]}
            />
            <Callout>
              We make no guarantee about anti-cheat enforcement.
            </Callout>
          </div>
        </section>
      </div>
    </>
  );
}
