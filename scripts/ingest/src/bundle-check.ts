import { execFileSync } from "node:child_process";
import { Effect, Schema } from "effect";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import sources from "../sources.json";
import { BundleError } from "./bundle";

const text = Schema.Trimmed.check(Schema.isMinLength(1));
const row = {
  id: Schema.Int.check(Schema.isGreaterThan(0)),
  entity: Schema.Struct({
    slug: text,
    names: Schema.Record(Schema.String, text),
    assetKeys: Schema.Array(text),
    effects: Schema.Array(Schema.Struct({ id: text, label: text })),
  }),
};
const level = Schema.Struct({
  level: Schema.Int,
  ascension: Schema.Int,
  baseAtkPoints: Schema.Finite,
});
const hit = Schema.Struct({
  id: Schema.Int,
  levels: Schema.NonEmptyArray(
    Schema.Struct({ multiplierPct: Schema.Finite, flatPoints: Schema.Finite })
  ),
});
const decodeRows = Schema.decodeUnknownEffect(
  Schema.Struct({
    resonators: Schema.Array(
      Schema.Struct({
        ...row,
        weaponType: text,
        element: text,
        levels: Schema.NonEmptyArray(level),
        minorNodes: Schema.Array(
          Schema.Struct({ key: text, value: Schema.Finite })
        ),
        hits: Schema.Array(hit),
      })
    ),
    weapons: Schema.Array(
      Schema.Struct({
        ...row,
        weaponType: text,
        rarityStars: Schema.Int,
        levels: Schema.NonEmptyArray(level),
        passiveValuesByRank: Schema.Array(
          Schema.Array(Schema.Struct({ value: Schema.Finite, unit: text }))
        ),
      })
    ),
    echoes: Schema.Array(
      Schema.Struct({
        ...row,
        cost: Schema.Literals([1, 3, 4]),
        sonataIds: Schema.Array(Schema.Int),
        hitsByRarity: Schema.Record(Schema.String, Schema.Array(hit)),
        phantoms: Schema.Array(Schema.Unknown),
      })
    ),
    sonatas: Schema.Array(
      Schema.Struct({ ...row, pieceThresholds: Schema.Array(Schema.Int) })
    ),
    items: Schema.Array(
      Schema.Struct({
        ...row,
        acquisition: Schema.Struct({
          kind: Schema.Literals(["free", "waveplates"]),
        }),
      })
    ),
  })
);

const leak =
  /(?:[a-z][a-z\d+.-]*:\/\/|www\.|github(?:usercontent)?\.com|WutheringWaves_Data|WW_Asset_Webp|wuthering-waves-(?:optimizer|assets)|wuwa-character-build-db|wuwa_api|WutheringData)/iu;

export const maxBundleBytes = 64 * 1024 * 1024;

export const bundleSources = (bundle: GameDataBundle) => [
  ...bundle.echoTables.substats.flatMap((t) => (t.odds ? [t.odds.source] : [])),
  ...bundle.yields.flatMap((y) => y.drops.map((d) => d.source)),
];

export const checkRows = Effect.fnUntraced(function* (
  bundle: GameDataBundle,
  json: string
) {
  yield* decodeRows(bundle.entities);
  for (const source of bundleSources(bundle)) {
    if (!Object.hasOwn(sources, source) || source === "allowed") {
      return yield* new BundleError({ message: `Unknown source: ${source}` });
    }
  }
  const match = leak.exec(json);
  if (match) {
    return yield* new BundleError({
      message: `Repository or URL in bundle: ${match[0]}`,
    });
  }
});

function sortedJson(value: unknown) {
  return JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => compare(a, b)))
      : v
  );
}

export function serialize(bundle: GameDataBundle) {
  // Sort sets only. Echo hits, ranks, nodes, tiers and timelines use positional indices.
  for (const rows of Object.values(bundle.entities)) {
    rows.sort((a, b) => a.id - b.id);
  }
  for (const r of bundle.entities.resonators) {
    r.hits.sort((a, b) => a.id - b.id);
  }
  const { steps, expItems, synthesis } = bundle.upgradeCosts;
  for (const step of steps) {
    step.materials.sort((a, b) => a.itemId - b.itemId);
  }
  steps.sort((a, b) => compare(sortedJson(a.target), sortedJson(b.target)));
  expItems.sort((a, b) => a.itemId - b.itemId);
  synthesis.sort((a, b) => a.inputItemId - b.inputItemId);
  bundle.echoTables.costs.sort((a, b) => a.rarityStars - b.rarityStars);
  bundle.echoTables.mainStats.sort(
    (a, b) =>
      a.rarityStars - b.rarityStars || a.cost - b.cost || a.level - b.level
  );
  bundle.echoTables.substats.sort(
    (a, b) => a.rarityStars - b.rarityStars || compare(a.key, b.key)
  );
  bundle.scenarios.sort((a, b) => compare(a.id, b.id));
  bundle.resonatorDefaults.sort((a, b) => a.resonatorId - b.resonatorId);
  return sortedJson(bundle);
}

function compare(a: string, b: string) {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

function index(bundle: GameDataBundle) {
  const entities = new Map<string, string>();
  const multipliers = new Map<string, string>();
  const costs = new Map<string, string>();
  for (const [kind, rows] of Object.entries(bundle.entities)) {
    for (const item of rows) {
      entities.set(`${kind}:${item.id}`, sortedJson(item));
    }
  }
  for (const role of bundle.entities.resonators) {
    for (const h of role.hits) {
      multipliers.set(`resonators:${role.id}:${h.id}`, sortedJson(h.levels));
    }
  }
  for (const echo of bundle.entities.echoes) {
    for (const [rarity, hits] of Object.entries(echo.hitsByRarity)) {
      for (const h of hits) {
        multipliers.set(
          `echoes:${echo.id}:${rarity}:${h.id}`,
          sortedJson(h.levels)
        );
      }
    }
  }
  for (const table of bundle.combatConstants.tables) {
    multipliers.set(`combat:${table.mechanic}`, sortedJson(table));
  }
  for (const [kind, value] of Object.entries(
    bundle.combatConstants.tuneBreakMultipliers
  )) {
    multipliers.set(`tune_break:${kind}`, sortedJson(value));
  }
  for (const step of bundle.upgradeCosts.steps) {
    costs.set(sortedJson(step.target), sortedJson(step));
  }
  for (const item of bundle.upgradeCosts.expItems) {
    costs.set(`exp:${item.itemId}`, sortedJson(item));
  }
  for (const recipe of bundle.upgradeCosts.synthesis) {
    costs.set(`synthesis:${recipe.inputItemId}`, sortedJson(recipe));
  }
  for (const cost of bundle.echoTables.costs) {
    costs.set(`echo:${cost.rarityStars}`, sortedJson(cost));
  }
  return { entities, multipliers, costs };
}

function changes(before: Map<string, string>, after: Map<string, string>) {
  return {
    added: [...after.keys()].filter((k) => !before.has(k)),
    removed: [...before.keys()].filter((k) => !after.has(k)),
    changed: [...after.keys()].filter(
      (k) => before.has(k) && before.get(k) !== after.get(k)
    ),
  };
}

export const compareBundles = Effect.fnUntraced(function* (
  previous: GameDataBundle,
  next: GameDataBundle,
  allowed: readonly string[]
) {
  const before = index(previous);
  const after = index(next);
  const entities = changes(before.entities, after.entities);
  const missing = entities.removed.filter((id) => !allowed.includes(id));
  if (missing.length) {
    return yield* new BundleError({
      message: `Unexpected removals: ${missing.join(", ")}`,
    });
  }
  return {
    entities,
    multipliers: changes(before.multipliers, after.multipliers),
    costs: changes(before.costs, after.costs),
  };
});

export const validate = (input: string) =>
  Effect.try({
    try: () =>
      execFileSync(
        "cargo",
        ["run", "--quiet", "-p", "wuwakit-schema", "--example", "check_bundle"],
        { input, stdio: "pipe" }
      ),
    catch: (error) => new BundleError({ message: String(error) }),
  });
