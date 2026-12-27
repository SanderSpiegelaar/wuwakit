import { Schema } from "effect";
import type { GuideSource } from "../../../packages/shared-types/src/generated/GuideSource";
import type { MetaGuide } from "../../../packages/shared-types/src/generated/MetaGuide";
import type { StatKey } from "../../../packages/shared-types/src/generated/StatKey";
import content from "../content/guides.json";
import sources from "../sources.json";

// Local snapshots project data/builds/{slug}.json from TheInternetUse7/wuwa-character-build-db v2.
const stats = new Map<string, StatKey>([
  ["Energy Regen", "energy_regen"],
  ["CRIT Rate", "crit_rate"],
  ["CRIT DMG", "crit_dmg"],
  ["ATK%", "atk_pct"],
  ["ATK", "atk_flat"],
  ["Heavy Attack DMG%", "heavy_dmg"],
  ["Resonance Skill DMG%", "skill_dmg"],
]);

const named = Schema.Struct({ name: Schema.String });
const priority = Schema.Struct({ stats: Schema.NonEmptyArray(named) });
const phase = Schema.Struct({ priorities: Schema.NonEmptyArray(priority) });
const tier = Schema.Struct({
  tier: Schema.String.check(Schema.isPattern(/^T\d+(?:\.5)?$/u)),
});
const role = Schema.Struct({
  tower_of_adversity: tier,
  whimpering_wastes: tier,
  value: tier,
});
const performance = Schema.Struct({
  pct: Schema.Finite.check(Schema.isGreaterThan(0)),
  scenario: Schema.Null,
});
const guide = Schema.Struct({
  schema_version: Schema.Literal(2),
  name: Schema.String,
  source: Schema.Struct({
    last_review_patch: Schema.String.check(Schema.isPattern(/^\d+\.\d+$/u)),
  }),
  echo_sets: Schema.NonEmptyArray(Schema.Struct({ set_name: Schema.String })),
  endgame_stat_targets: Schema.Array(
    Schema.Struct({ stat: Schema.String, min: Schema.NullOr(Schema.Finite) })
  ),
  echo_stats: Schema.Struct({
    substats: Schema.Struct({ phases: Schema.NonEmptyArray(phase) }),
  }),
  weapons: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      performance: Schema.Tuple([performance]),
    })
  ),
  synergies: Schema.Array(Schema.Struct({ characters: Schema.Array(named) })),
  ratings: Schema.Struct({ roles: Schema.Tuple([role]) }),
});
const decode = Schema.decodeUnknownSync(
  Schema.Struct({
    scrapedAt: Schema.Int.check(Schema.isGreaterThan(0)),
    guides: Schema.NonEmptyArray(guide),
  })
);

type Catalog = readonly {
  entity: { names: Record<string, string>; slug: string };
}[];
interface Catalogs {
  resonators: Catalog;
  sonatas: Catalog;
  weapons: Catalog;
}

function resolve(catalog: Catalog, name: string) {
  const matches = catalog.filter(({ entity }) => entity.names.en === name);
  const [match] = matches;
  if (!match || matches.length !== 1) {
    throw new Error(`Unknown or ambiguous guide name: ${name}`);
  }
  return match.entity.slug;
}

function normalize(
  build: typeof guide.Type,
  source: GuideSource,
  scrapedAt: number,
  entities: Catalogs
): MetaGuide {
  const [rating] = build.ratings.roles;
  const targets = build.endgame_stat_targets.filter(
    (t) => t.stat === "Energy Regen"
  );
  const erThreshold = targets[0]?.min;
  if (
    targets.length !== 1 ||
    typeof erThreshold !== "number" ||
    erThreshold < 0
  ) {
    throw new Error("Missing or invalid Energy Regen target");
  }
  const weapons = build.weapons.map((w) => ({
    slug: resolve(entities.weapons, w.name),
    relativePct: w.performance[0].pct,
  }));
  const substatPriority = build.echo_stats.substats.phases.flatMap((p) =>
    p.priorities.flatMap((group) =>
      group.stats.map(({ name }) => {
        const key = stats.get(name);
        if (!key) {
          throw new Error(`Unknown guide stat: ${name}`);
        }
        return key;
      })
    )
  );
  const row: MetaGuide = {
    resonatorSlug: resolve(entities.resonators, build.name),
    source,
    scrapedAt,
    patchVersion: build.source.last_review_patch,
    recommendedSets: build.echo_sets.map((s) =>
      resolve(entities.sonatas, s.set_name)
    ),
    erThreshold,
    substatPriority,
    // Verina's database lists ranks 1, 2, 3 in the percentage field.
    topWeapons:
      source === "build_db" &&
      build.name === "Verina" &&
      weapons.every((w, i) => w.relativePct === i + 1)
        ? []
        : weapons.slice(0, 3),
    synergies: build.synergies.flatMap((s) =>
      s.characters.map(({ name }) =>
        resolve(
          entities.resonators,
          name === "The Shorekeeper" ? "Shorekeeper" : name
        )
      )
    ),
    summaryNotes:
      source === "build_db" && build.name === "Mortefi"
        ? "The endgame and Whimpering Wastes ratings assume S6. The source rates S0 lower."
        : undefined,
    tierRatings: {
      endgame: rating.tower_of_adversity.tier,
      whimperingWastes: rating.whimpering_wastes.tier,
      value: rating.value.tier,
    },
  };
  if (Math.ceil(JSON.stringify(row).length / 4) >= 400) {
    throw new Error(`Guide too long: ${row.resonatorSlug}`);
  }
  return row;
}

type BySource<T> = Partial<Record<GuideSource, T>>;

export function guides(
  entities: Catalogs,
  inputs: BySource<unknown> = content,
  credits: BySource<string> = sources
) {
  const rows: MetaGuide[] = [];
  const skipped: BySource<string> = {};
  const attribution: BySource<{ credit: string; opinion: GuideSource }> = {};
  for (const source of ["build_db", "prydwen", "tethys"] as const) {
    const credit = credits[source]?.trim();
    if (!credit) {
      skipped[source] = "No credit in sources.json";
      continue;
    }
    if (inputs[source] === undefined) {
      skipped[source] = "No local guide data";
      continue;
    }
    const batch = decode(inputs[source]);
    attribution[source] = {
      credit,
      opinion: source === "build_db" ? "prydwen" : source,
    };
    for (const build of batch.guides) {
      const row = normalize(build, source, batch.scrapedAt, entities);
      if (
        rows.some(
          (r) => r.source === source && r.resonatorSlug === row.resonatorSlug
        )
      ) {
        throw new Error(`Duplicate guide: ${row.resonatorSlug}`);
      }
      rows.push(row);
    }
  }
  return { rows, skipped, attribution };
}
