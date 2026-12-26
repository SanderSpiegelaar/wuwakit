// @effect-diagnostics unstableApiUsage:off
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { ConfigProvider, Effect, FileSystem, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import patch from "../patch.json";
import { assemble, BundleError } from "./bundle";
import { checkRows, compareBundles, serialize } from "./bundle-check";
import { cache, loadTables } from "./cache";
import { fetchPatch } from "./upstream";

const validate = (input: string) =>
  Effect.try({
    try: () =>
      execFileSync(
        "cargo",
        ["run", "--quiet", "-p", "wuwakit-schema", "--example", "check_bundle"],
        { input }
      ),
    catch: (error) => new BundleError({ message: String(error) }),
  });

const version = Schema.String.check(
  Schema.isPattern(/^\d+\.\d+\.\d+-[1-9]\d*$/u)
);
const config = Schema.decodeUnknownEffect(
  Schema.Struct({
    version,
    previousVersion: Schema.NullOr(version),
    removedEntities: Schema.Array(Schema.String),
  })
);

await Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const settings = yield* config(patch);
  const dir = `dist/${settings.version}`;
  if (settings.version === settings.previousVersion) {
    return yield* new BundleError({
      message: "Previous version must differ from current version",
    });
  }
  const { requests } = yield* fetchPatch(cache);
  const { bundle, coverage } = yield* assemble(yield* loadTables);
  const json = serialize(bundle);
  yield* checkRows(bundle, json);
  yield* validate(json);
  let changes: Effect.Success<ReturnType<typeof compareBundles>> | null = null;
  if (settings.previousVersion) {
    const prior = yield* fs.readFileString(
      `dist/${settings.previousVersion}/game-data.json`
    );
    // Not validated: an older bundle may have an older format.
    changes = yield* compareBundles(
      JSON.parse(prior) as GameDataBundle,
      bundle,
      settings.removedEntities
    );
  }
  const bytes = Buffer.byteLength(json);
  const gzipBytes = gzipSync(json).length;
  const sections = Object.entries({
    ...bundle.entities,
    ...bundle.upgradeCosts,
    ...bundle.echoTables,
    scenarios: bundle.scenarios,
    resonatorDefaults: bundle.resonatorDefaults,
  })
    .map(([name, value]) => ({
      name,
      bytes: Buffer.byteLength(JSON.stringify(value)),
      rows: value.length,
    }))
    .sort((a, b) => b.bytes - a.bytes);
  const report = JSON.stringify(
    {
      ...settings,
      requests,
      sha256: createHash("sha256").update(json).digest("hex"),
      bytes,
      gzipBytes,
      sections,
      coverage,
      changes,
    },
    null,
    2
  );
  yield* fs.makeDirectory(dir, { recursive: true });
  yield* fs.writeFileString(`${dir}/game-data.json`, json);
  yield* fs.writeFileString(`${dir}/report.json`, report);
  yield* Effect.logInfo(dir, report);
}).pipe(
  Effect.provideService(
    ConfigProvider.ConfigProvider,
    ConfigProvider.fromEnv({ env: {} })
  ),
  Effect.provide(Layer.merge(NodeFileSystem.layer, FetchHttpClient.layer)),
  Effect.runPromise
);
