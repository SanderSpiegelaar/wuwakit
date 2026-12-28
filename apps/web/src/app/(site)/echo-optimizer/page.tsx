import { ChartColumn, Diamond, Sword, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { defaults } from "../../../../../../scripts/ingest/content/defaults.json";
import { patch } from "../../../../../../scripts/ingest/patch.json";
import { appRoutes } from "../../routes";
import { action, BackupDetails, PageHero, Tag } from "../components";
import { Facts, productMetadata, StructuredData } from "../product";
import "./optimizer.css";

const path = "/echo-optimizer";
export const metadata = productMetadata(
  path,
  "Echo Optimizer for Wuthering Waves Builds",
  "Compare your current Wuthering Waves build with the best one from your own weapons and Echoes. Set Energy Regen and Crit. Rate floors, then see the change."
);

const names: Record<number, string> = {
  1306: "Augusta",
  1204: "Mortefi",
  1503: "Verina",
};
const supported = defaults.map((entry) => {
  const name = names[entry.resonatorId];
  if (!name) {
    throw new Error(
      `Missing optimizer profile for Resonator ${entry.resonatorId}`
    );
  }
  return { ...entry, name };
});
const roster = new Intl.ListFormat("en-GB").format(
  supported.map(({ name }) => name)
);

function Floors() {
  return (
    <section id="floors">
      <h2>Set your own limits</h2>
      <p>
        A floor is the lowest value you accept. The optimizer only proposes
        builds that reach both floors. You can change these starting values.
      </p>
      <Facts
        columns={[
          "Resonator",
          "Energy Regen floor",
          "Crit. Rate floor",
          "Ranked by",
        ]}
        label="Starting floors"
        rows={supported.map(
          ({ name, energyRegenFloorPct, critRateFloorPct, score }) => [
            name,
            `${energyRegenFloorPct.value}%`,
            critRateFloorPct.value ? `${critRateFloorPct.value}%` : "None",
            score.kind === "own_dps"
              ? "Own DPS"
              : "Healing Bonus and ATK, with a full Rejuvenating Glow set",
          ]
        )}
      />
      <div className="pair">
        <p>
          The Energy Regen floors are meant to bring each Resonance Liberation
          back once per rotation. Mortefi’s 120% counts on Relativistic Jet at
          Rank 2 or higher. With a weapon that restores no Energy, set his floor
          to 127%.
        </p>
        <div>
          <h3>Other limits</h3>
          <ul className="points">
            <li>
              Lower the Echo cost limit from 12 if your Data Bank level does not
              allow 12 yet.
            </li>
            <li>Keep the weapon you wear and change only the Echoes.</li>
            <li>
              Keep the Echoes you wear and look for a better weapon. WuWaKit can
              still change which Echo is in the main slot, or fill an empty
              slot.
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}

export default function Optimizer() {
  return (
    <article className="product optimizer" data-doop-theme="augusta">
      <StructuredData
        name="WuWaKit Echo Optimizer"
        path={path}
        type="WebApplication"
      />
      <PageHero title="Find your best build with the gear you own">
        <p>
          Pick a Resonator, and WuWaKit searches your weapons and Echoes for a
          better build. It supports {roster} so far.
        </p>
        <Link className={action} href={appRoutes.builds} prefetch={false}>
          Open the optimizer
        </Link>{" "}
        <Link href={appRoutes.importGear} prefetch={false}>
          Import my gear
        </Link>
      </PageHero>
      <section className="site-width split">
        <div>
          <h2>See what changes and what holds you back</h2>
          <BackupDetails />
        </div>
        <ul className="lined">
          <li>
            <ChartColumn aria-hidden size={20} />
            Both builds show HP, ATK, DEF, Energy Regen, Crit. Rate and Crit.
            DMG.
          </li>
          <li>
            <Diamond aria-hidden size={20} />
            You see the weapon and all five Echo slots, and which Echo goes in
            the main slot.
          </li>
          <li>
            <TriangleAlert aria-hidden size={20} />A warning appears when your
            current build is below your Energy Regen or Crit. Rate floor.
          </li>
          <li>
            <Sword aria-hidden size={20} />
            If another weapon you own would raise the squad’s damage, you see
            its name. This check needs a complete build for all three
            Resonators.
          </li>
        </ul>
      </section>
      <div className="site-width">
        <Floors />
        <section>
          <h2>Gear several squads together</h2>
          <div className="pair">
            <div>
              Split your Resonators into two or three squads. Set priorities and
              share your plan with a link. The other player sees only Resonators
              they’ve also imported.
              <p>
                <Link href={appRoutes.squads} prefetch={false}>
                  Plan your squads
                </Link>
              </p>
            </div>
            <div>
              <Tag tone="Planned" />
              <p>
                When two squads want the same Echo, building them one by one
                leaves the second squad with what remains. The optimizer will
                compare squads together, use each weapon and Echo only once and
                list which items to move.
              </p>
            </div>
          </div>
        </section>
        <section>
          <h2>Supported Resonators</h2>
          <ul className="roster">
            {supported.map(({ name }) => (
              <li
                key={name}
                style={{
                  backgroundImage: `url(/site/${name.toLowerCase()}-world.webp)`,
                }}
              >
                <h3>{name}</h3>
              </li>
            ))}
          </ul>
          <p>
            You get no number for any other Resonator. We add one when its
            skills, rotation and floors are ready.
          </p>
        </section>
        <section>
          <h2>Know the limits</h2>
          <ul className="rules">
            <li>
              <strong>One team and one rotation</strong>All results use {roster}{" "}
              in one loop against one enemy. The loop takes 25 seconds on the
              challenge timer, or about 37 seconds with time stops. DPS uses the
              challenge timer. Your real DPS will differ, so use the change
              between two builds.
            </li>
            <li>
              <strong>Not yet checked in the game</strong>We have not compared
              the damage with hits recorded in the game.
            </li>
            <li>
              <strong>Some main Echoes rank too low</strong>The rotation counts
              the active skill of one main Echo per Resonator. A different main
              Echo keeps its passive bonus, but its skill damage is not counted.
            </li>
            <li>
              <strong>Large bags</strong>WuWaKit may search a shortlist instead
              of every combination. The result tells you when it did.
            </li>
            <li>
              <strong>Endgame stages</strong>Stage buffs are not calculated.
            </li>
            <li>
              <strong>Missing details</strong>An Echo or weapon with a missing
              required stat, level or rank is left out and listed. WuWaKit does
              not guess it.
            </li>
          </ul>
          <p>
            Game data is from patch {patch}. We checked the starting values on
            December 26, 2026.
          </p>
          <Link href="/how-it-works#damage">
            Read how the damage is calculated
          </Link>
        </section>
      </div>
    </article>
  );
}
