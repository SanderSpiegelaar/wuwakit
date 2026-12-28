import {
  ChartNoAxesColumn,
  ChartSpline,
  CircleDot,
  FileText,
  FolderSearch,
  RectangleEllipsis,
} from "lucide-react";
import { repository } from "../../routes";
import { action, Callout, PageHero, Tag } from "../components";
import { Facts, productMetadata, Safeguards, StructuredData } from "../product";
import "./how.css";

const path = "/how-it-works";
export const metadata = productMetadata(
  path,
  "How WuWaKit Calculates and What It Reads",
  "How WuWaKit works out Wuthering Waves damage, which numbers are exact or estimated, what the Windows app reads, and where your data and AI key go."
);

function Status() {
  return (
    <section className="split">
      <div>
        <h2>What works today</h2>
        <p>WuWaKit is in development. This is the state of each part.</p>
      </div>
      <Facts
        columns={["Part", "State"]}
        label="Current features"
        rows={[
          [
            "Compare builds",
            "Works for Augusta, Mortefi and Verina in one team rotation.",
          ],
          [
            "Import and export gear",
            "You can import JSON, review changes, save your gear and export it again.",
          ],
          [
            "Chance that tuning improves a build",
            "Works for Augusta, Mortefi and Verina. Each Echo in your bag shows its chance and tuning cost.",
          ],
          [
            "Which upgrade to farm first",
            "Works for the same three Resonators in their equipped gear. Upgrades without known drop rates aren’t ranked.",
          ],
          [
            "Several squads from one bag",
            "You can plan two or three squads, set priorities and share a link. The other player sees only Resonators they’ve also imported. You can find gear for Augusta, Mortefi and Verina together and see what to move. Assigning gear across multiple squads is still planned.",
          ],
          [
            "Windows app",
            <>
              <Tag tone="Planned" />
              <p>
                The reader works on test screenshots. The app cannot scan or
                sync yet.
              </p>
            </>,
          ],
          [
            "Convene history",
            <>
              <Tag tone="Planned" />
              <p>
                The website can show synced pulls and pity. Importing from game
                logs has not been tested with a live account.
              </p>
            </>,
          ],
          [
            "AI advice",
            "Your provider can highlight scheduled upgrades, flag Echoes to review or suggest when to save pulls. WuWaKit checks the references and writes the advice. No real provider has been tested yet.",
          ],
        ]}
      />
    </section>
  );
}

function Information() {
  return (
    <section>
      <h2>Four kinds of information</h2>
      <div className="kinds">
        <div>
          <ChartNoAxesColumn aria-hidden />
          <h3>Read</h3>
          <p>A value from your screen or your import.</p>
          <p>For example, the substats on your Echo.</p>
        </div>
        <div>
          <CircleDot aria-hidden />
          <h3>
            Calculated <Tag tone="Exact" />
          </h3>
          <p>The same input always gives the same exact result.</p>
          <p>
            For example, the chance that one or two new substats improve your
            build.
          </p>
        </div>
        <div>
          <ChartSpline aria-hidden />
          <h3>
            Estimated <Tag tone="Estimate" />
          </h3>
          <p>We simulate it, or part of the input is missing.</p>
          <p>
            For example, the chance that three or more new substats improve your
            build.
          </p>
        </div>
        <div>
          <RectangleEllipsis aria-hidden />
          <h3>Unknown</h3>
          <p>We have not seen it.</p>
          <p>For example, the level of an Echo you never opened.</p>
        </div>
      </div>
      <div className="pair">
        <div>
          <p>
            For an estimated tuning chance, WuWaKit simulates 10,000 full
            tunings of that Echo. The standard error is at most 0.5 percentage
            points.
          </p>
          <p>
            An unknown stat is never counted as zero in the build search.
            WuWaKit leaves out and lists gear with a missing required stat,
            level or rank.
          </p>
        </div>
        <figure className="roll-key">
          <figcaption>
            <Tag tone="Sample" /> The False Sovereign
          </figcaption>
          <div>
            <div aria-hidden="true" className="roll-bars">
              <i />
              <i />
              <i />
              <i />
              <i />
            </div>
            Bar height shows the roll tier. Square ends mark Crit rolls. Stripes
            mean unread, a hollow bar is ready to tune and a dot marks a closed
            slot.
          </div>
        </figure>
      </div>
    </section>
  );
}

function Damage() {
  return (
    <section id="damage">
      <h2>How damage is worked out</h2>
      <div className="pair">
        <p>One hit is a multiplication.</p>
        <p>
          You can repeat this example by hand. It is a test case, not a real
          build. We round only the displayed numbers.
        </p>
      </div>
      <ol className="damage-steps">
        <li>
          <span>
            Start with the stat that the skill uses, such as ATK. It includes
            your Resonator, weapon, Echoes and active Sonata effects.
          </span>
          <strong>2,000 ATK</strong>
        </li>
        <li>
          <span>Multiply by the skill’s percentage at your Forte level.</span>
          <strong>100% skill</strong>
        </li>
        <li>
          <span>
            Add your DMG Bonuses together. A total of 30% means that you
            multiply by 1.30. Add up Deepen effects, which the game calls
            “amplified”, and multiply by that total in the same way.
          </span>
          <strong>2,000 × 1.30 = 2,600</strong>
        </li>
        <li>
          <span>
            Reduce the result for the enemy’s DEF. Divide 800 + 8 × your level
            by that same number plus the enemy’s DEF after DEF ignore and
            reduction.
          </span>
          <div>
            Resonator and enemy at level 90. Enemy DEF is 1,512.
            <strong>1,520 ÷ (1,520 + 1,512) ≈ 50.1%</strong>After DEF, the hit
            is 1,303.
          </div>
        </li>
        <li>
          <span>Apply the enemy’s resistance to that element.</span>
          <div>
            10% resistance<strong>1,303 × 0.90 ≈ 1,173</strong>
          </div>
        </li>
        <li>
          <span>
            For a critical hit, multiply by Crit. DMG. The average hit weighs
            critical and normal hits by your Crit. Rate, up to 100%.
          </span>
          <strong>50% Crit. Rate, 250% Crit. DMG</strong>
        </li>
      </ol>
      <dl className="damage-result">
        <div>
          <dt>Normal hit</dt>
          <dd>1,173</dd>
        </div>
        <div>
          <dt>Critical hit</dt>
          <dd>2,933</dd>
        </div>
        <div>
          <dt>Average hit</dt>
          <dd>2,053</dd>
        </div>
      </dl>
      <div className="pair">
        <p>
          For DPS, we add the average damage of every hit in a fixed rotation
          and divide by its length. Today there is one rotation with Augusta,
          Mortefi and Verina against one enemy. It takes 25 seconds on the
          challenge timer, or about 37 seconds with time stops. DPS uses the
          challenge timer. Use DPS to compare two builds. It does not predict
          your clear time.
        </p>
        <p>
          Verina is ranked by a score for her Healing Bonus and ATK, not by her
          own damage.
        </p>
      </div>
    </section>
  );
}

function Checks() {
  return (
    <section>
      <h2>How we check the results</h2>
      <div className="checks">
        <Facts
          columns={["Check", "Result"]}
          label="Calculation checks"
          rows={[
            [
              "Single hits against test cases from Wuthering Tools, the open-source calculator whose formula we adapted",
              "They match",
            ],
            [
              "ATK of three level 80 builds against the number in the game, patch 4.0",
              "Within 1 point",
            ],
            [
              "Browser and native calculations on the same test account",
              "Same result within the 0.01% we allow",
            ],
            [
              "Fast build search against trying every combination on small test bags",
              "Same result",
            ],
            ["Damage against hits recorded in the game", "Not done yet"],
          ]}
        />
        <p>
          The last check matters most. We plan to record single hits, and each
          must land within 1 point of the number the game shows. Until then,
          damage is calculated but not confirmed in the game.
        </p>
      </div>
    </section>
  );
}

function Windows() {
  return (
    <section className="pair" id="scanner">
      <div>
        <h2>What the Windows app reads</h2>
        <Tag tone="Planned" />
        <p>The parts we have built read the following.</p>
        <ul className="sources">
          <li>
            <div>
              <strong>The game window you choose.</strong> Windows gives the app
              a picture of that window. Your PC reads the text in it. The first
              version reads English game text only.
            </div>
          </li>
          <li>
            <FileText aria-hidden />
            <div>
              <strong>Two game log files</strong> to find the link to your
              Convene history. The app decodes one of them in memory and does
              not save the link.
            </div>
          </li>
          <li>
            <FolderSearch aria-hidden />
            <div>
              <strong>Your game folder’s location.</strong> The app looks in
              common install folders and in the Windows list of installed
              programs.
            </div>
          </li>
        </ul>
        <p>
          To import Convene history, the app will send details from that link,
          including your player ID, to the game’s own history server.
        </p>
      </div>
      <div>
        <h2>What the Windows app never does</h2>
        <Safeguards />
        <Callout>We make no guarantee about anti-cheat enforcement.</Callout>
        <p>
          Kuro Games’ terms forbid “unauthorized third-party programs such as
          cheating programs”. It is unclear whether that covers reading the
          screen or decoding a local game log to find your Convene history link.
          Kuro Games can suspend or end an account at its discretion and without
          notice.
        </p>
      </div>
    </section>
  );
}

export default function HowItWorks() {
  return (
    <article className="product how">
      <StructuredData name="How WuWaKit works" path={path} type="WebPage" />
      <PageHero title="How WuWaKit works">
        <p>
          WuWaKit calculates damage from your own gear with fixed formulas, not
          with AI. It tells you when a number is estimated or unknown. The
          planned Windows app will read your game window, local game logs and
          the location of the game folder.
        </p>
      </PageHero>
      <div className="site-width">
        <Status />
        <Information />
        <Damage />
        <Checks />
        <Windows />
        <section id="data">
          <h2>Where your data goes</h2>
          <Facts
            columns={["Data", "Where it is kept", "Who receives it"]}
            label="Data storage and recipients"
            rows={[
              ["An import without sign-in", "This browser", "Nobody"],
              [
                "An import saved to your account",
                "Your online account",
                "WuWaKit, when you save the changes",
              ],
              [
                "Your scan (planned)",
                "Your PC",
                "WuWaKit, only after you pair the app with your account",
              ],
              ["Screenshots and game logs", "Your PC", "Nobody"],
              [
                "Convene link details, including your player ID (planned)",
                "In memory on your PC during import",
                "The game’s history server when you import pulls",
              ],
              [
                "Planner data and advice",
                "In this tab while the planner is open",
                "When you start, your provider receives the patch, coverage gaps and the previewed upgrades, Echoes or pull details. Pull advice includes roster and target IDs, pity, guarantees and active banners. Raw history stays out of the request.",
              ],
              [
                "Your AI key",
                "This browser",
                "Only your chosen provider when you start a request",
              ],
            ]}
          />
          <p>
            Preview the account data before you start. Requests go straight from
            your browser to your provider. The code refuses to send them to
            WuWaKit’s own addresses. Any script that runs on our page could read
            a saved key, so clear it when you stop using it.
          </p>
        </section>
        <section className="split">
          <h2>Known limits</h2>
          <ul className="rules">
            <li>
              Only Augusta, Mortefi and Verina are calculated. Other Resonators
              show as unsupported.
            </li>
            <li>
              When your bag is large, the search may check only a shortlist. The
              result says so.
            </li>
            <li>Buffs from endgame stages are not calculated.</li>
            <li>
              The active skill of a main Echo counts only for the Echoes in our
              rotation. Other main Echoes are undervalued.
            </li>
            <li>
              Some conditional weapon and Sonata effects count as inactive.
            </li>
            <li>
              There is no tuning chance for 3-star and 4-star Echoes because we
              found no published odds.
            </li>
          </ul>
        </section>
        <section className="source-code">
          <h2>Read the source code</h2>
          <p>
            WuWaKit is open source under GPL-3.0. You can read every formula and
            every request it makes.
          </p>
          <a className={action} href={repository}>
            Read the source code
          </a>
        </section>
      </div>
    </article>
  );
}
