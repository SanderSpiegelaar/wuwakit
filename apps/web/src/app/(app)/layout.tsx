import type { Metadata } from "next";
import { GameDataStatus } from "@/game-data/status";
import { Navigation } from "./navigation";

export const metadata: Metadata = {
  title: "WuWaKit",
  robots: { index: false },
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-[900px] px-5 pb-4 min-[701px]:px-[clamp(32px,4vw,60px)] min-[1101px]:max-w-[1440px]">
      <header className="flex items-start gap-[clamp(16px,1.65vw,26px)] pt-1.5 pb-2.5 text-base min-[701px]:py-3.5 min-[1101px]:min-h-24 min-[1101px]:items-center">
        <span className="display-heading text-xl leading-[44px]">WuWaKit</span>
        <Navigation />
      </header>
      <main className="focus-visible:-outline-offset-2" id="main" tabIndex={-1}>
        <GameDataStatus>{children}</GameDataStatus>
      </main>
    </div>
  );
}
