"use client";

import {
  AudioLines,
  Cpu,
  FileInput,
  History,
  KeyRound,
  MonitorSmartphone,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const pages = [
  { href: "/", name: "Solver", icon: Cpu },
  { href: "/echoes", name: "Echo bag", icon: AudioLines },
  { href: "/devices", name: "Devices", icon: MonitorSmartphone },
  { href: "/provider", name: "AI provider", icon: KeyRound },
  { href: "/app/import", name: "Import", icon: FileInput },
  { href: "/app/convene", name: "Convene", icon: History },
];

export function Navigation() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-wrap gap-1">
      {pages.map(({ href, name, icon: Icon }) => (
        <Link
          aria-current={pathname === href ? "page" : undefined}
          className="text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-foreground aria-[current=page]:bg-secondary aria-[current=page]:text-foreground flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium focus-visible:outline-2 sm:min-h-9"
          href={href}
          key={href}
        >
          <Icon aria-hidden="true" className="size-4" />
          {name}
        </Link>
      ))}
    </nav>
  );
}
