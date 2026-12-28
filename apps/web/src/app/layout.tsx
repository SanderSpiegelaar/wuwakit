import "@workspace/ui/globals.css";
import type { Metadata } from "next";
import { Archivo, Geist } from "next/font/google";
import { GameDataStatus } from "@/game-data/status";
import { Navigation } from "./navigation";

const sans = Geist({ subsets: ["latin"], variable: "--geist" });
const heading = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--archivo",
});

export const metadata: Metadata = {
  title: "WuWaKit",
  description: "Wuthering Waves account optimizer and planner",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      className={`dark ${sans.variable} ${heading.variable} font-sans antialiased`}
      lang="en"
    >
      <body className="mx-auto max-w-[900px] px-5 pb-4 min-[701px]:px-[clamp(32px,4vw,60px)] min-[1101px]:max-w-[1440px]">
        <a
          className="focus:bg-primary focus:text-primary-foreground sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-10 focus:rounded-md focus:px-4 focus:py-2"
          href="#main"
        >
          Skip to content
        </a>
        <header className="flex items-start gap-[clamp(16px,1.65vw,26px)] pt-1.5 pb-2.5 text-base min-[701px]:py-3.5 min-[1101px]:min-h-24 min-[1101px]:items-center">
          <span className="display-heading text-xl leading-[44px]">
            WuWaKit
          </span>
          <Navigation />
        </header>
        <main
          className="focus-visible:-outline-offset-2"
          id="main"
          tabIndex={-1}
        >
          <GameDataStatus>{children}</GameDataStatus>
        </main>
      </body>
    </html>
  );
}
