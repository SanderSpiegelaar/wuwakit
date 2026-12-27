import { Effect, Schema as S } from "effect";
import type { EndgameCycle } from "../../../packages/shared-types/src/generated/EndgameCycle";
import dates from "../content/cycle-dates.json";
import patch from "../patch.json";
import type { ReadPage } from "./cycle-stages";
import { dpmatrix, dungeonLevels, toa, whiwa } from "./cycle-stages";
import { PublishError } from "./publish";

const modes = {
  toa: "tower_of_adversity",
  whiwa: "whimpering_wastes",
  dpmatrix: "doubled_pawns_matrix",
} as const;
const positive = S.Int.check(S.isGreaterThan(0));
const day = S.String.check(S.isPattern(/^\d{4}-\d{2}-\d{2}$/u));
const time = S.String.check(S.isPattern(/^(?:[01]\d|2[0-3]):[0-5]\d$/u));
const bounds = S.Struct({ start: day, finish: day, current: S.Boolean });
const towers = S.Struct({
  seasons: S.NonEmptyArray(
    S.Union([
      S.Struct({ id: S.Literal(0) }),
      S.Struct({ id: positive, ...bounds.fields }),
    ])
  ),
});
const seas = S.NonEmptyArray(
  S.Union([
    S.Struct({ Season: S.Literal(0) }),
    S.Struct({ Season: positive, ...bounds.fields }),
  ])
);
const matrices = S.NonEmptyArray(S.Struct({ Season: positive }));
const interval = S.Struct({ start: S.String, finish: S.String });
const calendar = S.Struct({
  confirmedServerReset: S.Record(S.String, S.Unknown),
  dpmatrix: S.Record(S.String, S.Unknown),
});
const serverTime = (date: string) => {
  const ms = Date.parse(`${date}:00Z`);
  if (
    !Number.isFinite(ms) ||
    new Date(ms).toISOString() !== `${date}:00.000Z`
  ) {
    throw new Error(`Invalid server date ${date}`);
  }
  return ms;
};
function seasons(
  mode: keyof typeof modes,
  raw: unknown,
  config: typeof calendar.Type
) {
  if (mode === "dpmatrix") {
    const ids = S.decodeUnknownSync(matrices)(raw).map((s) => s.Season);
    const latest = Math.max(...ids);
    return ids
      .filter((id) => id === latest || config.dpmatrix[id])
      .map((id) => ({
        id,
        dates:
          config.dpmatrix[id] === undefined
            ? undefined
            : S.decodeUnknownSync(interval)(config.dpmatrix[id]),
      }));
  }
  const listed =
    mode === "toa"
      ? S.decodeUnknownSync(towers)(raw).seasons.flatMap((s) =>
          "start" in s ? [s] : []
        )
      : S.decodeUnknownSync(seas)(raw).flatMap((s) =>
          "start" in s ? [{ ...s, id: s.Season }] : []
        );
  const active = listed.filter((s) => s.current);
  const [now] = active;
  if (!now || active.length !== 1) {
    throw new Error("Expected one current season");
  }
  const next = listed.find((s) => s.start === now.finish);
  const reset = S.decodeUnknownSync(S.UndefinedOr(time))(
    config.confirmedServerReset[mode]
  );
  return (next ? [now, next] : [now]).map((s) => ({
    id: s.id,
    dates: reset
      ? { start: `${s.start}T${reset}`, finish: `${s.finish}T${reset}` }
      : undefined,
  }));
}
export const dungeonPath = `https://raw.githubusercontent.com/Arikatsu/WutheringWaves_Data/${patch.arikatsu}/BinData/instance_dungeon/instancedungeon.json`;
export const fetchPage: ReadPage = async (path) => {
  const response = await fetch(
    path === dungeonPath ? path : `https://api-v2.encore.moe/api/en/${path}`,
    {
      headers: { "User-Agent": "DataClient/1.0" },
      signal: AbortSignal.timeout(15_000),
    }
  );
  if (!response.ok) {
    throw new Error(`${path}: HTTP ${response.status}`);
  }
  return response.json();
};
async function collect(
  mode: keyof typeof modes,
  read: ReadPage,
  input: unknown
) {
  const config = S.decodeUnknownSync(calendar)(input);
  const list = seasons(mode, await read(mode), config);
  const levels =
    mode === "whiwa"
      ? dungeonLevels(await read(dungeonPath))
      : new Map<number, number>();
  const cache = new Map<string, unknown>();
  const monster: ReadPage = async (path) => {
    if (!cache.has(path)) {
      cache.set(path, await read(path));
    }
    return cache.get(path);
  };
  const rows: EndgameCycle[] = [];
  const errors: string[] = [];
  const report: Array<{
    id: number;
    skipped?: string;
    buffs: string[];
    stages: ReturnType<typeof toa>["stages"];
    observations: string[];
  }> = [];
  const parse = {
    toa,
    dpmatrix,
    whiwa: (page: unknown, id: number) => whiwa(page, id, levels, monster),
  };
  for (const item of list) {
    const { id } = item;
    try {
      // biome-ignore lint/performance/noAwaitInLoops: Encore requests must be sequential.
      const page = await read(`${mode}/${id}`);
      const data = await parse[mode](page, id);
      if (!Object.keys(data.stages).length) {
        throw new Error(`Empty ${mode}/${id}`);
      }
      const skipped = item.dates
        ? undefined
        : `Not published: missing content/cycle-dates.json ${mode === "dpmatrix" ? `dpmatrix.${id}` : `confirmedServerReset.${mode}`}`;
      report.push({ id, skipped, ...data, buffs: [...data.buffs] });
      if (!item.dates) {
        continue;
      }
      const startsAt = serverTime(item.dates.start);
      const endsAt = serverTime(item.dates.finish);
      if (startsAt >= endsAt) {
        throw new Error(`Invalid interval ${mode}/${id}`);
      }
      rows.push({
        mode: modes[mode],
        cycleId: String(id),
        startsAt,
        startsBasis: "server",
        endsAt,
        endsBasis: "server",
        buffsJson: JSON.stringify([...data.buffs]),
        stagesJson: JSON.stringify(data.stages),
      });
    } catch (error) {
      errors.push(`${mode}/${id}: ${error}`);
    }
  }
  return { report, rows, errors };
}
export function refresh(
  read: ReadPage,
  input: unknown,
  upload?: (body: string) => Effect.Effect<unknown, PublishError>
) {
  return Effect.forEach(
    ["toa", "whiwa", "dpmatrix"] as const,
    (mode) =>
      Effect.gen(function* () {
        const { report, rows, errors } = yield* Effect.tryPromise({
          try: () => collect(mode, read, input),
          catch: (error) => new PublishError({ message: String(error) }),
        });
        if (upload && rows.length) {
          yield* upload(JSON.stringify({ table: "endgameCycles", rows }));
        }
        return { mode, report, rows, errors };
      }).pipe(
        Effect.catch((error) =>
          Effect.succeed({
            mode,
            errors: [error.message],
            rows: [],
            report: [],
          })
        )
      ),
    { concurrency: 1 }
  );
}
export async function runCycles(upload?: Parameters<typeof refresh>[2]) {
  const results = await Effect.runPromise(refresh(fetchPage, dates, upload));
  console.log(JSON.stringify(results, null, 2));
  if (results.some((r) => r.errors.length)) {
    process.exitCode = 1;
  }
}
if (import.meta.main) {
  await runCycles();
}
