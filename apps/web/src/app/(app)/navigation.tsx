"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { appRoutes } from "../routes";

const pages = [
  { href: appRoutes.builds, name: "Builds" },
  { href: appRoutes.echoes, name: "Echoes" },
  { href: appRoutes.squads, name: "Squads" },
  { href: appRoutes.farming, name: "Farming" },
  { href: appRoutes.convene, name: "Convene" },
  { href: appRoutes.planner, name: "Planner" },
  { href: appRoutes.importGear, name: "Import my gear" },
  { href: appRoutes.account, name: "Account" },
];

export function Navigation() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const section = [
    appRoutes.devices,
    appRoutes.provider,
    appRoutes.deleteAccount,
  ].includes(pathname)
    ? appRoutes.account
    : pathname;
  return (
    <nav
      aria-label="Main"
      className="ml-auto grid max-[1101px]:justify-items-end min-[1101px]:block min-[1101px]:flex-1"
    >
      <button
        aria-controls="sections"
        aria-expanded={open}
        className="aria-expanded:text-primary flex min-h-11 items-center gap-2 font-medium min-[1101px]:hidden"
        onClick={() => setOpen(!open)}
        type="button"
      >
        Menu{" "}
        <ChevronDown
          aria-hidden
          className={open ? "size-5 rotate-180" : "size-5"}
        />
      </button>
      <div
        className={`${open ? "grid" : "hidden"} max-[1101px]:border-input max-[1101px]:bg-card max-[1101px]:rounded-md max-[1101px]:border max-[1101px]:px-5 max-[1101px]:py-2 min-[1101px]:flex min-[1101px]:gap-[clamp(16px,1.65vw,26px)]`}
        id="sections"
      >
        {pages.map(({ href, name }) => (
          <Link
            aria-current={section === href ? "page" : undefined}
            className="text-muted-foreground decoration-primary hover:text-foreground aria-[current=page]:text-foreground flex min-h-11 items-center font-medium decoration-2 underline-offset-[9px] hover:underline aria-[current=page]:underline min-[1101px]:nth-last-2:ml-auto"
            href={href}
            key={href}
            onClick={() => setOpen(false)}
          >
            {name}
          </Link>
        ))}
      </div>
    </nav>
  );
}
