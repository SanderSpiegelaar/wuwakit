import { buttonVariants } from "@workspace/ui/components/button";
import { Info } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";

export const action = buttonVariants({ size: "sm", className: "site-action" });

export function PageHero({
  title,
  art,
  children,
}: {
  title: string;
  art?: string;
  children: ReactNode;
}) {
  return (
    <section className="site-width page-hero">
      {!!art && (
        <Image alt="" fill sizes="(max-width: 700px) 100vw, 55vw" src={art} />
      )}
      <div>
        <h1>{title}</h1>
        {children}
      </div>
    </section>
  );
}

export function BackupDetails() {
  return (
    <p>
      Wuthering Tools and Tacet Lab backups leave out some build details. After
      importing, open Builds and choose “Check details” to add them before you
      compare builds.
    </p>
  );
}

export function Callout({ children }: { children: ReactNode }) {
  return (
    <div className="site-callout">
      <Info aria-hidden size={22} />
      <div>{children}</div>
    </div>
  );
}

export function Tag({
  tone,
}: {
  tone: "Planned" | "Sample" | "Exact" | "Estimate";
}) {
  return (
    <span className="site-tag" data-tone={tone}>
      {tone}
    </span>
  );
}

export function DataTable({
  children,
  label,
}: {
  children: ReactNode;
  label: string;
}) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users scroll wide tables with the arrow keys.
    <section aria-label={label} className="site-table" tabIndex={0}>
      <table aria-label={label}>{children}</table>
    </section>
  );
}
