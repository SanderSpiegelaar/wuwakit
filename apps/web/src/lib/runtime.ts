import { ManagedRuntime } from "effect";
import { bundleWorker } from "../game-data/worker";

export const runtime = ManagedRuntime.make(bundleWorker);
