// Effect HTTP and filesystem APIs are pinned to 4.2.2.
// @effect-diagnostics unstableApiUsage:off
import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { fetchPatch } from "./upstream";

await fetchPatch("scripts/ingest/.cache").pipe(
  Effect.provide(Layer.merge(NodeFileSystem.layer, FetchHttpClient.layer)),
  Effect.tap(({ files, requests }) =>
    Effect.logInfo(`Validated ${files} files, ${requests} HTTP requests`)
  ),
  Effect.runPromise
);
