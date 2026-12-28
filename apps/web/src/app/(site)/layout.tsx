import { Menu } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { appRoutes, origin, pages } from "../routes";
import { action } from "./components";
import "./site.css";

export const metadata: Metadata = {
  metadataBase: new URL(origin),
  title: { default: "WuWaKit", template: "%s | WuWaKit" },
  description: "Find a Wuthering Waves build from your own Echoes and weapons.",
};

function Header() {
  const links = pages
    .filter((page) => page.header)
    .map(({ path, label }) => (
      <Link href={path} key={path}>
        {label}
      </Link>
    ));
  const open = (
    <Link className={action} href={appRoutes.builds} prefetch={false}>
      Open app
    </Link>
  );
  return (
    <header className="site-width site-header">
      <Link className="site-brand" href="/">
        <svg aria-hidden="true" height="34" viewBox="0 0 40 40" width="34">
          <path
            d="M1 18 7 11 15 26 12 33ZM10 8l5-5 9 18-4 9ZM23 13l5-6 3 6-5 10ZM24 31l11-19 4 6-12 19Z"
            fill="currentColor"
          />
        </svg>
        WuWaKit
      </Link>
      <nav aria-label="Main" className="site-desktop">
        {links}
        {open}
      </nav>
      <details className="site-mobile">
        <summary aria-label="Menu">
          <Menu aria-hidden />
        </summary>
        <nav aria-label="Main">
          {links}
          {open}
        </nav>
      </details>
    </header>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-width">
        <nav aria-label="Footer">
          {pages.map(({ path, label }) => (
            <Link href={path} key={path}>
              {label}
            </Link>
          ))}
          <a href="https://github.com/SanderSpiegelaar/wuwakit">
            Source code (GPL-3.0)
          </a>
        </nav>
        <p>
          WuWaKit is an unofficial fan project. It is not made by Kuro Games.
        </p>
        <p>
          Wuthering Waves © Kuro Games. Icons provided by alt3ri. Game data
          compiled by Arikatsu.
        </p>
      </div>
    </footer>
  );
}

export default function SiteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="site">
      <Header />
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <Footer />
    </div>
  );
}
