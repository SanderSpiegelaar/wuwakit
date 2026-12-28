import Image from "next/image";
import Link from "next/link";
import { appRoutes, calculator, tools } from "@/app/routes";
import { Tag } from "../components";
import { CalculatorLink, EchoHero } from "../echo";
import { productMetadata } from "../product";
import { RollStrip, SampleOdds } from "../sample";
import "./tools.css";
export const metadata = productMetadata(
  tools.path,
  "Wuthering Waves Tools: Echo Tuning Chances",
  "See your chance to roll the Echo substats you want, and what the next tune costs, before you spend Tuners. Free, and you do not need an account."
);

export default function Tools() {
  return (
    <>
      <EchoHero art="puppet" page={tools} title="Wuthering Waves tools">
        Check your chances before you spend Tuners and Echo EXP. The tools are
        free, and you do not need an account.
      </EchoHero>
      <div className="site-width echo-body">
        <section className="tool-sample">
          <div>
            <h2>{calculator.label}</h2>
            <p>
              Enter a 5-star Echo and the substats you want. You see the chance
              on the next tune, the chance over all remaining slots, and what
              both cost.
            </p>
            <CalculatorLink />
          </div>
          <div>
            <div className="tool-preview">
              <div>
                <Tag tone="Sample" />
                <p>
                  +15, with ATK% 8.6%, Energy Regen 9.2% and Basic Attack DMG
                  Bonus 7.9%
                </p>
              </div>
              <RollStrip />
            </div>
            <SampleOdds />
            <p>Crit. Rate or Crit. DMG</p>
          </div>
        </section>
        <section className="echo-grid tool-build">
          <div>
            <h2>Your own builds</h2>
            <p>
              The calculator looks at one Echo. Compare whole builds from the
              Echoes you own.
            </p>
            <Link href={appRoutes.builds} prefetch={false}>
              Compare builds
            </Link>
            <br />
            <Link href="/echo-optimizer">How the Echo optimizer works</Link>
          </div>
          <div>
            {[
              "false-sovereign",
              "hurriclaw",
              "heron",
              "predator",
              "traffic",
            ].map((name) => (
              <Image
                alt=""
                height={160}
                key={name}
                src={`/site/${name}.webp`}
                width={160}
              />
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
