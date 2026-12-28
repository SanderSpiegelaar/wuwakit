import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { appRoutes, cost, imports, odds, origin } from "../routes";
import { action, BackupDetails, Callout, DataTable, Tag } from "./components";
import { HomeSample } from "./sample";
import "./home.css";

const title = "WuWaKit: Free, Unofficial Wuthering Waves Echo Optimizer";
const description =
  "See your best build from the Wuthering Waves Echoes and weapons you own. Import your gear for free and compare builds for Augusta, Mortefi and Verina.";
export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: "/" },
  openGraph: {
    title,
    description,
    url: "/",
    type: "website",
    siteName: "WuWaKit",
  },
  twitter: { card: "summary_large_image", title, description },
};

function Hero() {
  return (
    <section className="home-hero">
      <div className="home-scene">
        <div aria-hidden="true" className="home-sun">
          <div />
        </div>
        <Image
          alt="Changli, a Resonator from Wuthering Waves"
          height={960}
          preload
          src="/site/changli.webp"
          unoptimized
          width={696}
        />
      </div>
      <div className="site-width">
        <h1>
          Make every <span>Echo count.</span>
        </h1>
        <p>
          See your best build from the Echoes and weapons you own in Wuthering
          Waves.
        </p>
        <div className="home-actions">
          <Link className={action} href={appRoutes.importGear} prefetch={false}>
            Import my gear
          </Link>
          <Link className={action} href={appRoutes.builds} prefetch={false}>
            Open app
          </Link>
        </div>
        <p>
          WuWaKit is free and in development. You can import your gear and save
          it in this browser without signing in.
        </p>
      </div>
    </section>
  );
}

function Imports() {
  return (
    <section className="site-width home-imports">
      <h2>Bring in your Echoes without typing each one</h2>
      <p>
        Choose a JSON file or paste its contents. Review what changes before you
        save. You can export your gear again at any time.
      </p>
      <BackupDetails />
      <DataTable label="Ways to import gear">
        <thead>
          <tr>
            <th scope="col">Way</th>
            <th scope="col">Good for</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">JSON file</th>
            <td>Backups from WuWaKit, Wuthering Tools or Tacet Lab</td>
            <td>
              <Link href={appRoutes.importGear} prefetch={false}>
                Import my gear
              </Link>
            </td>
          </tr>
          <tr>
            <th scope="row">Build card from the official Discord bot</th>
            <td>One build, if you play on phone or console</td>
            <td>
              <Tag tone="Planned" />
            </td>
          </tr>
          <tr>
            <th scope="row">Windows scanner</th>
            <td>4-star and 5-star Echoes you open in the game on PC</td>
            <td>
              <Tag tone="Planned" />
            </td>
          </tr>
        </tbody>
      </DataTable>
      <Callout>We make no guarantee about anti-cheat enforcement.</Callout>
      <Link href={imports.path}>Compare the import options →</Link>
    </section>
  );
}

export default function Home() {
  return (
    <>
      <script type="application/ld+json">
        {JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "WebSite", name: "WuWaKit", url: origin },
            {
              "@type": "Organization",
              name: "WuWaKit",
              url: origin,
              logo: `${origin}/icon.svg`,
            },
          ],
        })}
      </script>
      <Hero />
      <HomeSample />
      <div className="site-width home-options">
        <section>
          <h2>Find a better build in your own bag</h2>
          <p>
            Pick a Resonator. WuWaKit searches your weapons and Echoes, and
            shows the result next to what you wear now.
          </p>
          <p>It supports Augusta, Mortefi and Verina so far.</p>
          <Link href="/echo-optimizer">See what the optimizer does</Link>
        </section>
        <section>
          <h2>Plan several squads from one bag</h2>
          <p>
            Split your Resonators into two or three squads. Move them between
            squads and share your plan with a link. The other player sees only
            Resonators they’ve also imported.
          </p>
          <Link href={appRoutes.squads} prefetch={false}>
            Plan your squads
          </Link>
        </section>
      </div>
      <Imports />
      <section className="site-width home-scanner">
        <div>
          <h2>You play, the scanner only reads</h2>
          <p>
            The planned Windows scanner reads the game window you choose and
            local game logs. To find the logs, it also looks for the game’s
            install folder. It does not read game memory, add code to the game,
            press keys or ask for administrator rights.
          </p>
          <Callout>We make no guarantee about anti-cheat enforcement.</Callout>
          <Link href="/how-it-works#scanner">See what WuWaKit reads</Link>
        </div>
      </section>
      <section className="site-width echo-body">
        <h2>Before you spend Tuners</h2>
        <div className="home-guides">
          <Link href={odds.path}>Substat odds and values</Link>
          <Link href={cost.path}>The cost to reach +25</Link>
        </div>
      </section>
    </>
  );
}
