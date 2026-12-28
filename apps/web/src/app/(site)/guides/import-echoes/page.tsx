import Link from "next/link";
import { appRoutes, imports } from "@/app/routes";
import { action, BackupDetails, Callout, Tag } from "../../components";
import { CalculatorLink, EchoHero } from "../../echo";
import { Facts, productMetadata } from "../../product";
import "./import.css";
export const metadata = productMetadata(
  imports.path,
  "Import Echoes from PC, Phone or Console",
  "Import a JSON backup from WuWaKit, Wuthering Tools or Tacet Lab. Review your gear and save it in this browser. Windows scanning and build cards are planned."
);
export default function Imports() {
  return (
    <>
      <EchoHero
        art="game"
        page={imports}
        title="Import your Echoes from PC, phone or console"
      >
        Import a JSON backup from WuWaKit, Wuthering Tools or Tacet Lab. You can
        review your gear and save it in this browser without an account. The
        Windows scanner and build cards are planned.
      </EchoHero>
      <div className="site-width echo-body import-guide">
        <section>
          <Facts
            columns={["You play on", "Import", "What you get", "Status"]}
            label="Ways to import"
            rows={[
              [
                "Any platform",
                <a href="#json-file" key="json">
                  JSON file
                </a>,
                "The gear saved in your backup",
                "Available",
              ],
              [
                "Windows PC",
                <a href="#windows-scanner" key="scanner">
                  Windows scanner
                </a>,
                "4-star and 5-star Echoes you open",
                <Tag key="scanner" tone="Planned" />,
              ],
              [
                "Phone or console",
                <a href="#build-card" key="card">
                  Build card
                </a>,
                "The five Echoes of one Resonator",
                <Tag key="card" tone="Planned" />,
              ],
            ]}
          />
          <Callout>We make no guarantee about anti-cheat enforcement.</Callout>
          <p>
            You see what changes before you save. Echoes missing from the backup
            stay in your bag, but an import can change who wears them.
          </p>
        </section>
        <section id="json-file">
          <h2>JSON file</h2>
          <p>
            Choose a full account backup from the tool where you keep your gear.
          </p>
          <BackupDetails />
          <Facts
            columns={["Tool", "Where to get the file", "What to check"]}
            label="JSON formats"
            rows={[
              [
                "WuWaKit (WOS)",
                "Import my gear → Export JSON → Entire account → Prepare export → Download JSON",
                "Choose WuWaKit (WOS) as the export format.",
              ],
              [
                "Wuthering Tools v11",
                "Settings → Backup & Restore → Download .json",
                "Add Resonator level, ascension, Resonance Chain, Forte levels, inherent skills and minor nodes. Add weapon level, ascension and rank, plus Echo level and main stat value. Check for incomplete substats.",
              ],
              [
                "Tacet Lab v7",
                "Export → Download backup",
                "Add Resonator and weapon ascensions, inherent skills, minor nodes and equipped Echo slots. Check Forte levels if the file leaves them out.",
              ],
            ]}
          />
        </section>
        <section className="echo-grid">
          <div>
            <h2>Review and save your gear</h2>
            <Link
              className={action}
              href={appRoutes.importGear}
              prefetch={false}
            >
              Import my gear
            </Link>
          </div>
          <ol>
            <li>Open Import my gear and wait for game data to load.</li>
            <li>
              Choose a file or open Paste JSON text instead. Use one method at a
              time. The limit is 10 MB and 4,000 records.
            </li>
            <li>
              Set Import format to match your backup, then choose Review gear.
            </li>
            <li>
              Check the changes and answer any questions about matching Echoes.
              Choose “Not sure, decide later” to skip an uncertain match and
              leave the saved Echo unchanged.
            </li>
            <li>
              Choose Save in this browser. If you’re signed in and want to sync
              instead, choose Review for account and check the changes before
              you choose Save to account.
            </li>
          </ol>
        </section>
        <section className="echo-grid echo-rule" id="windows-scanner">
          <div>
            <h2>
              Windows scanner <Tag tone="Planned" />
            </h2>
            <p>
              The scanner will read the game window on your screen. You open an
              Echo in the game, and the app saves it.
            </p>
            <p>
              It will skip Echoes you do not open, 2-star and 3-star Echoes, and
              game text in a language other than English.
            </p>
            <Callout>
              The app will read the screen and local logs, and look for the
              game’s install folder. We make no guarantee about anti-cheat
              enforcement.
            </Callout>
            <Link href="/echo-scanner">
              See what the scanner shows and what it needs
            </Link>
          </div>
          <div id="build-card">
            <h2>
              Build card <Tag tone="Planned" />
            </h2>
            <p>
              A build card is an image of one Resonator’s build from the
              official Wuthering Waves Discord bot. It shows that Resonator’s
              equipped Echoes. You will need to enter the Resonator and weapon
              details yourself.
            </p>
          </div>
        </section>
        <section className="echo-grid echo-rule">
          <div>
            <h2>
              If your PC is paired <Tag tone="Planned" />
            </h2>
            <p>
              Only the paired Windows app will be able to change your synced
              Echoes, weapons and Resonators. You can save a separate import in
              this browser.
            </p>
          </div>
          <div>
            <h2>After the import</h2>
            <Link href={appRoutes.builds} prefetch={false}>
              Compare builds from your Echoes
            </Link>
            <br />
            <Link href="/echo-optimizer">How the Echo optimizer works</Link>
            <p>
              To check one Echo without an import, use the tuning calculator.
            </p>
            <CalculatorLink />
          </div>
        </section>
      </div>
    </>
  );
}
