"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import { appRoutes, pages } from "../routes";
import { action } from "./components";

export function MobileMenu() {
  const menu = useRef<HTMLDetailsElement>(null);
  function close() {
    if (menu.current) {
      menu.current.open = false;
    }
  }
  return (
    <details className="site-mobile" ref={menu}>
      <summary aria-label="Menu">
        <Menu aria-hidden />
      </summary>
      <nav aria-label="Main">
        {pages
          .filter((page) => page.header)
          .map(({ path, label }) => (
            <Link href={path} key={path} onNavigate={close}>
              {label}
            </Link>
          ))}
        <Link
          className={action}
          href={appRoutes.builds}
          onNavigate={close}
          prefetch={false}
        >
          Open app
        </Link>
      </nav>
    </details>
  );
}
