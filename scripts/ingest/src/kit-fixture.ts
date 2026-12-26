// bun scripts/ingest/src/kit-fixture.ts (from repository root)
// @effect-diagnostics unstableApiUsage:off
import * as NodeFileSystem from "@effect/platform-node-shared/NodeFileSystem";
import { Effect, FileSystem, Schema } from "effect";
import patch from "../patch.json";
import { normalizeEchoes } from "./echoes";
import { normalizeKits } from "./effects";
import { normalizeEquipmentEffects } from "./equipment";
import { normalizeResonators } from "./resonators";
import { tables } from "./tables";
import { decodeTable } from "./upstream";
import { normalizeWeapons } from "./weapons";

await Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  function read<T>(path: string, schema: Schema.ConstraintDecoder<T>) {
    return fs
      .readFileString(`scripts/ingest/.cache/${patch.arikatsu}/${path}.json`)
      .pipe(Effect.flatMap((body) => decodeTable(path, schema, body)));
  }
  const english = yield* read(
    "Textmaps/en/multi_text/MultiText",
    Schema.Struct({ Id: Schema.String, Content: Schema.String })
  );
  const texts = new Map(english.map((r) => [r.Id, r.Content]));
  const decoded = yield* Effect.forEach(
    Object.entries(tables),
    ([name, schema]) =>
      read<unknown>(`BinData/${name}`, schema).pipe(
        Effect.map((data) => [name, data] as const)
      )
  );
  const rows = Object.fromEntries(decoded) as {
    [K in keyof typeof tables]: (typeof tables)[K]["Type"][];
  };
  const { resonators } = yield* normalizeResonators(rows, texts);
  const kits = yield* normalizeKits(resonators, rows, texts);
  const { weapons } = yield* normalizeWeapons(rows, texts);
  const { echoes, sonatas, echoTables } = yield* normalizeEchoes(rows, texts);
  const gear = yield* normalizeEquipmentEffects(echoes, rows, texts);
  yield* Effect.logInfo(
    kits.length,
    weapons.length,
    echoes.length,
    sonatas.length
  );
  function select<T extends { id: number }>(all: T[], ids: number[]) {
    return ids.map((id) => {
      const item = all.find((x) => x.id === id);
      if (!item) {
        throw new Error(`Missing fixture row ${id}`);
      }
      return item;
    });
  }
  const entities = {
    resonators: select(kits, [1306, 1204, 1503]),
    weapons: select(
      weapons,
      [21_010_046, 21_030_084, 21_050_024, 21_010_015, 21_030_015, 21_050_036]
    ),
    echoes: select(
      echoes,
      [
        6_000_121, 6_000_085, 6_000_060, 6_000_057, 390_077_022, 6_000_164,
        6_000_163, 6_000_075, 6_000_076, 6_000_061, 6_000_062, 390_077_021,
        390_077_025, 390_070_051, 390_070_052,
      ]
    ),
    sonatas: select(sonatas, [3, 7, 13, 20]),
    items: [],
  };
  for (const x of [...entities.weapons, ...entities.resonators]) {
    x.levels.splice(0, x.levels.length - 1);
  }
  for (const category of ["weapons", "echoes", "sonatas"] as const) {
    for (const x of entities[category]) {
      const effects = gear[category].get(x.id);
      if (!effects) {
        throw new Error(`Missing effects for ${x.id}`);
      }
      x.entity.effects = effects;
    }
  }
  for (const e of entities.echoes) {
    e.hitsByRarity = { 5: e.hitsByRarity[5] ?? [] };
  }
  const mainStats = echoTables.mainStats.filter(
    (x) => x.level === 25 && x.rarityStars === 5
  );
  yield* fs.writeFileString(
    "crates/wuwa-formulas/tests/kits/patch.json",
    `${JSON.stringify([entities, mainStats])}\n`
  );
}).pipe(Effect.provide(NodeFileSystem.layer), Effect.runPromise);
