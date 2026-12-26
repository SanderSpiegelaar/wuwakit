"use client";

import { Button } from "@workspace/ui/components/button";
import { wrap } from "comlink";
import { useState } from "react";
import type { SolverApi } from "@/workers/solver.worker";

/** Proves the browser, worker, and Rust path. Replace with the first solver view. */
export function SolverCheck() {
  const [status, setStatus] = useState("");

  async function run() {
    setStatus("Running");
    const worker = new Worker(
      new URL("../workers/solver.worker.ts", import.meta.url),
      { type: "module" }
    );
    worker.onerror = () => setStatus("The solver worker failed to load");
    try {
      setStatus(`2 + 3 = ${await wrap<SolverApi>(worker).add(2, 3)}`);
    } catch (error) {
      setStatus(`Solver failed: ${String(error)}`);
    } finally {
      worker.terminate();
    }
  }

  return (
    <>
      <Button onClick={run}>Check solver</Button>
      <p role="status">{status}</p>
    </>
  );
}
