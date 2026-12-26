// @effect-diagnostics unstableApiUsage:off
import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { Effect } from "effect";
import { loadTables } from "./cache";
import { normalizeEchoes } from "./echoes";
import { normalizeEquipmentEffects } from "./equipment";
import { equipmentCoverage } from "./equipment-coverage";

await Effect.gen(function* () {
  const { rows, texts } = yield* loadTables;
  const { echoes } = yield* normalizeEchoes(rows, texts);
  const catalog = yield* normalizeEquipmentEffects(echoes, rows, texts);
  for (const line of equipmentCoverage(catalog)) {
    yield* Effect.logInfo(line);
  }
}).pipe(Effect.provide(NodeFileSystem.layer), Effect.runPromise);
