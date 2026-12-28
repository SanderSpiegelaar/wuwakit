import Link from "next/link";
import type { ReactNode } from "react";
import { calculator, guides, origin, tools } from "../routes";
import { action, PageHero } from "./components";
import { StructuredData } from "./product";
import "./echo.css";

interface Entry {
  label: string;
  path: string;
}
export function EchoHero({
  page,
  art,
  children,
  title = page.label,
}: {
  page: Entry;
  art: string;
  children: ReactNode;
  title?: string;
}) {
  const parent = page === calculator ? tools : guides;
  const trail = [parent, page];
  return (
    <div className="echo-hero" data-art={art}>
      <StructuredData
        name={title}
        path={page.path}
        type={page === calculator ? "WebApplication" : "WebPage"}
      />
      <PageHero art={`/site/${art}.webp`} title={title}>
        {page !== guides && page !== tools && (
          <>
            <nav aria-label="Breadcrumb">
              <Link href={parent.path}>{parent.label}</Link> / {page.label}
            </nav>
            <script type="application/ld+json">
              {JSON.stringify({
                "@context": "https://schema.org",
                "@type": "BreadcrumbList",
                itemListElement: trail.map(({ label, path }, i) => ({
                  "@type": "ListItem",
                  position: i + 1,
                  name: label,
                  item: origin + path,
                })),
              })}
            </script>
          </>
        )}
        <p>{children}</p>
      </PageHero>
    </div>
  );
}
export function CalculatorLink() {
  return (
    <Link className={action} href={calculator.path}>
      Open the calculator
    </Link>
  );
}
