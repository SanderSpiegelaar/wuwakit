// @effect-diagnostics unstableApiUsage:off

import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { Image } from "bun";
import { ConfigProvider, Effect, FileSystem, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import patch from "../patch.json";
import { assemble, BundleError } from "./bundle";
import {
  checkRows,
  compareBundles,
  maxBundleBytes,
  serialize,
  validate,
} from "./bundle-check";
import { cache, loadTables } from "./cache";
import { iconPlan, resolveIcons } from "./icons";
import { versionPattern } from "./publish";
import { fetchPatch } from "./upstream";

const version = Schema.String.check(Schema.isPattern(versionPattern));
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
  const tables = yield* loadTables;
  const { bundle, coverage } = yield* assemble(tables);
  const start = performance.now();
  const icons = yield* resolveIcons(
    iconPlan(bundle.entities, tables.rows),
    dir,
    async (data) => {
      // Metadata only reads the header. Decoding finds a truncated file.
      await new Image(data).resize(1, 1).png().bytes();
      return new Image(data).metadata();
    }
  );
  yield* Effect.logInfo("Icon resolution ms", performance.now() - start);
  const json = serialize(bundle);
  const bytes = Buffer.byteLength(json);
  if (bytes > maxBundleBytes) {
    return yield* new BundleError({ message: "Bundle exceeds 64 MiB" });
  }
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
      icons,
      changes,
    },
    null,
    2
  );
  yield* fs.makeDirectory(dir, { recursive: true });
  yield* fs.writeFileString(`${dir}/game-data.json`, json);
  yield* fs.writeFileString(`${dir}/report.json`, report);
  yield* fs.writeFileString(
    `${dir}/report.sha256`,
    createHash("sha256").update(report).digest("hex")
  );
  yield* Effect.logInfo(dir, {
    bytes,
    gzipBytes,
    coverage,
    changes,
    missingIcons: icons
      .filter((row) => row.missing.length)
      .map(({ id, missing }) => ({ id, missing })),
  });
}).pipe(
  Effect.provideService(
    ConfigProvider.ConfigProvider,
    ConfigProvider.fromEnv({ env: {} })
  ),
  Effect.provide(Layer.merge(NodeFileSystem.layer, FetchHttpClient.layer)),
  Effect.runPromise
);
