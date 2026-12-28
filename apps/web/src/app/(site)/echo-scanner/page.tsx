import Link from "next/link";
import { appRoutes } from "../../routes";
import { Callout, PageHero, Tag } from "../components";
import { Facts, productMetadata, Safeguards, StructuredData } from "../product";
import "./scanner.css";

const path = "/echo-scanner";
export const metadata = productMetadata(
  path,
  "Wuthering Waves Echo Scanner for Windows PC",
  "The WuWaKit Windows scanner is in development. See what it will read from Wuthering Waves, how to set it up and what we tested."
);

function Overlay() {
  return (
    <section>
      <div className="pair">
        <div>
          <h2>See your chance while you tune</h2>
          <Tag tone="Planned" />
          <p>
            When you open an Echo, a small overlay beside its details will show
            your chances and costs.
          </p>
        </div>
        <ul className="points">
          <li>Your chance that the next tune improves a build</li>
          <li>Your chance if you fill every slot</li>
          <li>The Tuners and Echo EXP you can expect to spend</li>
          <li>Which Resonator gains the most from this Echo</li>
        </ul>
      </div>
      <figure className="overlay-scene">
        <figcaption>
          <Tag tone="Planned" /> <strong>Echo tuning overlay</strong>
          <span>Next tune</span>
          <span>Every slot filled</span>
          <span>Echo EXP</span>
          <span>Premium Tuners</span>
        </figcaption>
        <div>Nightmare: Violet-Feathered Heron</div>
      </figure>
      <div className="pair">
        <p>
          “Improves a build” means that the best build with this Echo beats the
          best build we find without it. The app first needs a supported
          Resonator, its skills and enough of your gear to build without this
          Echo. It will use our starting floors, even if you changed them in the
          optimizer.
        </p>
        <p>
          The chance will cover 5-star Echoes. The overlay will say when we
          cannot work it out, and when we checked only a shortlist of builds.
          Your clicks will go through to the game. The overlay will hide when
          you leave the Echo screens.
          <br />
          <Link href="/echo-optimizer#floors">
            See supported Resonators and starting floors
          </Link>
        </p>
      </div>
    </section>
  );
}

export default function Scanner() {
  return (
    <article className="product scanner">
      <StructuredData
        name="WuWaKit Echo Scanner"
        path={path}
        type="SoftwareApplication"
      />
      <PageHero title="Scan your Echoes instead of typing them">
        <p>
          The WuWaKit scanner is a Windows app that will read your Echoes from
          the game window while you play. It is in development, so there is no
          download yet.
        </p>
        <Callout>
          We make no guarantee about anti-cheat enforcement.
          <Link href="/how-it-works#scanner">Read about the risk</Link>
        </Callout>
      </PageHero>
      <div className="site-width">
        <Overlay />
        <section>
          <h2>Set up in three steps</h2>
          <p>This is the planned setup.</p>
          <ol className="setup">
            <li>Install the app. It will not ask for administrator rights.</li>
            <li>
              Set the game text to English. Then choose the Wuthering Waves
              window in the app and start scanning.
            </li>
            <li>
              Open <strong>Backpack &gt; Echoes</strong> and select an Echo.
              Wait until its details stop moving.
            </li>
          </ol>
          <div className="pair">
            <p>
              You will not need an account to scan. You will need one only to
              sync your Echoes to the website.
            </p>
            <p>
              The app will add only what you open. It will not click or scroll
              through your bag for you.
            </p>
          </div>
          <Link href={appRoutes.importGear} prefetch={false}>
            Import a JSON backup now
          </Link>
        </section>
        <section className="split">
          <div>
            <h2>What it will read</h2>
            <p>
              The reader works on our test screenshots. It is not connected to
              the app yet.
            </p>
            <p>
              It cannot read Forte levels or the Echo slots on the Resonator
              screen yet.
            </p>
            <p>
              Your screen images will be read on your PC and will not be
              uploaded.
            </p>
            <Link href="/how-it-works#data">See what sync stores</Link>
          </div>
          <Facts
            columns={["Source", "What the app takes from it"]}
            label="Scanner sources"
            rows={[
              [
                "Echo bag",
                "4-star and 5-star Echoes, including name, Sonata, cost, level, stats, owner, lock and discard mark",
              ],
              ["Echo upgrade and tuning", "New level and new substats"],
              ["Weapons", "Name, level, ascension, rank and owner"],
              ["Resonator overview", "Name, level, ascension and stats"],
              ["Resonance Chain", "Unlocked nodes"],
              [
                "Game folder",
                "Its location, from common install folders and the Windows list of installed programs",
              ],
              [
                "Local game logs",
                "The link to your Convene history, used to import your pulls. Open that history in the game first.",
              ],
            ]}
          />
        </section>
        <section className="scanner-panel">
          <h2>What it does not do</h2>
          <Safeguards />
        </section>
        <section>
          <h2>What we have tested</h2>
          <p>
            These are tests of separate parts. The full app has not been tested
            with the game yet.
          </p>
          <Facts
            columns={["Part", "Tested", "Not tested or not ready"]}
            label="Windows tests"
            rows={[
              [
                "Reading text",
                "3840×2160 screenshots with English text and HDR off",
                "Other resolutions, HDR and other languages",
              ],
              [
                "Recognizing screens and icons",
                "The same screenshots, also scaled to 2560×1440 and 1920×1080",
                "Other screen shapes and HDR",
              ],
              [
                "Capturing the game window",
                "1920×1080, 1920×1200, 2560×1440 and 2560×1600",
                "HDR and settled fullscreen at these sizes",
              ],
              [
                "Overlay over the game",
                "Windows 11 with DirectX 12 on a 3840×2160 screen, fullscreen and windowed, HDR off",
                "Windows 10, DirectX 11 and HDR",
              ],
            ]}
          />
        </section>
      </div>
    </article>
  );
}
