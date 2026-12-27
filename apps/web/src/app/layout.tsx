import "@workspace/ui/globals.css";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { GameDataStatus } from "@/game-data/status";
import { UserMenu } from "./account";
import { Navigation } from "./navigation";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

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
      className={`dark ${sans.variable} ${mono.variable} font-sans antialiased`}
      lang="en"
    >
      <body>
        <a
          className="focus:bg-primary focus:text-primary-foreground sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-10 focus:rounded-md focus:px-4 focus:py-2"
          href="#main"
        >
          Skip to content
        </a>
        <header className="bg-card border-b">
          <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-8 sm:px-8">
            <span className="flex items-center gap-2 font-semibold tracking-tight">
              <span
                aria-hidden="true"
                className="bg-primary text-primary-foreground grid size-7 place-items-center rounded-lg text-sm"
              >
                W
              </span>
              WuWaKit
            </span>
            <Navigation />
            <UserMenu />
          </div>
        </header>
        <main
          className="mx-auto max-w-5xl px-4 py-8 focus-visible:outline-2 focus-visible:-outline-offset-2 sm:px-8"
          id="main"
          tabIndex={-1}
        >
          <GameDataStatus>{children}</GameDataStatus>
        </main>
      </body>
    </html>
  );
}
