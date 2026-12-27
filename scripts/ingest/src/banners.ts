import { readFileSync } from "node:fs";
import { Effect, Schema as S } from "effect";
import banners from "../content/banners.json";
import { pools, servers } from "../content/convene.json";
import type { batchUpload } from "./batch-upload";
import { configuredUpload } from "./batch-upload";

const basis = S.Literals(["utc", "server"]);
export const decodeBanners = S.decodeUnknownSync(
  S.Array(
    S.Struct({
      cardPoolType: S.Int,
      featuredIds: S.NonEmptyArray(S.Int),
      startsAt: S.Int,
      startsBasis: basis,
      endsAt: S.Int,
      endsBasis: basis,
      patchVersion: S.String.check(S.isPattern(/^\d+\.\d+$/u)),
      sourceUrl: S.String.check(
        S.isPattern(
          /^https:\/\/wutheringwaves\.kurogames\.com\/en\/main\/news\/detail\/[1-9]\d*$/u
        )
      ),
    })
  )
);
const entity = S.Struct({ id: S.Int });
const catalog = S.decodeUnknownSync(
  S.Struct({
    entities: S.Struct({
      resonators: S.Array(entity),
      weapons: S.Array(entity),
    }),
  })
);
type Row = ReturnType<typeof decodeBanners>[number];

export function interval(row: Row, offsetMinutes: number) {
  const offset = offsetMinutes * 60_000;
  return {
    start: row.startsAt - (row.startsBasis === "server" ? offset : 0),
    end: row.endsAt - (row.endsBasis === "server" ? offset : 0),
  };
}

function checkIntervals(row: Row, prior: readonly Row[]) {
  for (const { utcOffsetMinutes } of servers) {
    const { start, end } = interval(row, utcOffsetMinutes);
    if (row.endsAt <= row.startsAt || end <= start) {
      throw new Error(`Invalid banner interval at ${row.startsAt}`);
    }
    for (const other of prior) {
      const window = interval(other, utcOffsetMinutes);
      if (
        start < window.end &&
        window.start < end &&
        row.featuredIds.some((id) => other.featuredIds.includes(id))
      ) {
        throw new Error(
          `Overlapping banners in ${row.cardPoolType} at ${row.startsAt}`
        );
      }
    }
  }
}

export function checkBanners(
  input: unknown,
  bundle: unknown,
  previous: unknown
) {
  const rows = decodeBanners(input);
  const { entities } = catalog(bundle);
  for (const [index, row] of rows.entries()) {
    const pool = pools.find((p) => p.cardPoolType === row.cardPoolType);
    if (!(pool && [1, 2, 10, 11, 12, 13].includes(row.cardPoolType))) {
      throw new Error(`Unknown banner pool ${row.cardPoolType}`);
    }
    const items =
      pool.itemKind === "weapon" ? entities.weapons : entities.resonators;
    for (const id of row.featuredIds) {
      if (!items.some((item) => item.id === id)) {
        throw new Error(`Unknown featured ID ${id} in ${pool.name}`);
      }
    }
    const prior = rows
      .slice(0, index)
      .filter((other) => other.cardPoolType === row.cardPoolType);
    if (prior.some((other) => other.startsAt === row.startsAt)) {
      throw new Error(
        `Duplicate banner key ${row.cardPoolType}, ${row.startsAt}`
      );
    }
    checkIntervals(row, prior);
  }
  for (const { cardPoolType, startsAt } of decodeBanners(previous)) {
    if (
      !rows.some(
        (row) => row.cardPoolType === cardPoolType && row.startsAt === startsAt
      )
    ) {
      console.warn("Old banner key remains in Convex", {
        cardPoolType,
        startsAt,
      });
    }
  }
  return rows;
}

export function uploadBanners(
  rows: readonly Row[],
  upload: ReturnType<typeof batchUpload>
) {
  return upload(JSON.stringify({ table: "banners", rows }));
}

if (import.meta.main) {
  const [mode, path, previous, ...args] = process.argv.slice(2);
  if (
    !(path && (mode === "check" || (mode === "upload" && previous))) ||
    (mode === "check" && args.length)
  ) {
    throw new Error(
      "Usage: banners.ts check game-data.json [previous.json] | upload game-data.json previous.json [--prod --confirm-production=banners]"
    );
  }
  const rows = checkBanners(
    banners,
    JSON.parse(readFileSync(path, "utf8")),
    previous ? JSON.parse(readFileSync(previous, "utf8")) : []
  );
  console.log(`Checked ${rows.length} confirmed banner rows`);
  if (mode === "upload") {
    await Effect.runPromise(
      uploadBanners(rows, await configuredUpload("banners", args))
    );
  }
}
