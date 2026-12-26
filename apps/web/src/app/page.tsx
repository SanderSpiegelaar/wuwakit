import { SolverCheck } from "./solver-check";

export default function Page() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4">
      <h1 className="text-2xl font-medium">WuWaKit</h1>
      <SolverCheck />
    </main>
  );
}
