import { Cpu } from "lucide-react";
import { GameDataStatus } from "@/game-data/status";
import { SolverCheck } from "./solver-check";

export default function Page() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Solver</h1>
      <section className="bg-card mt-5 flex flex-col gap-5 rounded-xl border p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Cpu aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <div>
            <h2 className="font-medium">Browser check</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              Run a small calculation to check that the solver works on this
              device.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3 text-sm sm:flex-row-reverse">
          <SolverCheck />
        </div>
      </section>
      <GameDataStatus />
    </>
  );
}
