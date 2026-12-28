import {
  CloudOff,
  CodeXml,
  Cpu,
  MousePointer2Off,
  ShieldOff,
} from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { origin } from "../routes";
import { DataTable } from "./components";
import "./product.css";

export function productMetadata(
  url: string,
  title: string,
  description: string
): Metadata {
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type: "website",
      siteName: "WuWaKit",
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

export function StructuredData({
  type,
  name,
  path,
}: {
  type: "WebApplication" | "SoftwareApplication" | "WebPage";
  name: string;
  path: string;
}) {
  return (
    <script type="application/ld+json">
      {JSON.stringify({
        "@context": "https://schema.org",
        "@type": type,
        name,
        url: origin + path,
        operatingSystem: type === "SoftwareApplication" ? "Windows" : undefined,
      })}
    </script>
  );
}

export function Facts({
  label,
  columns,
  rows,
}: {
  label: string;
  columns: string[];
  rows: [string, ...ReactNode[]][];
}) {
  return (
    <DataTable label={label}>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([title, ...cells]) => (
          <tr key={title}>
            <th scope="row">{title}</th>
            {cells.map((cell, index) => (
              <td data-label={columns[index + 1]} key={columns[index + 1]}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

export function Safeguards() {
  return (
    <ul className="safeguards">
      <li>
        <Cpu aria-hidden size={20} />
        It does not read or change game memory.
      </li>
      <li>
        <CodeXml aria-hidden size={20} />
        It does not add code to the game.
      </li>
      <li>
        <MousePointer2Off aria-hidden size={20} />
        It does not press keys or move your mouse.
      </li>
      <li>
        <ShieldOff aria-hidden size={20} />
        It does not ask for administrator rights.
      </li>
      <li>
        <CloudOff aria-hidden size={20} />
        It does not upload screenshots or game logs.
      </li>
    </ul>
  );
}
