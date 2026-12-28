import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { calculator, guides, origin, tools } from "../routes";
import { action, DataTable, PageHero } from "./components";
import "./echo.css";

interface Entry {
  label: string;
  path: string;
}
export function pageMetadata(
  { path }: Entry,
  title: string,
  description: string
): Metadata {
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      url: path,
      type: "website",
      siteName: "WuWaKit",
    },
    twitter: { card: "summary_large_image", title, description },
  };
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
export function Table({
  label,
  head,
  rows,
}: {
  label: string;
  head: string[];
  rows: ReactNode[][];
}) {
  return (
    <DataTable label={label}>
      <thead>
        <tr>
          {head.map((name) => (
            <th key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, ...cells]) => (
          <tr key={String(name)}>
            <th scope="row">{name}</th>
            {cells.map((cell, i) => (
              <td key={head[i + 1]}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}
