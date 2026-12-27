import { validate } from "convex-helpers/validators";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import { batch, wellFormed } from "../../../convex/ingest";
import banners from "../content/banners.json";
import { servers } from "../content/convene.json";
import {
  checkBanners,
  decodeBanners,
  interval,
  uploadBanners,
} from "./banners";
import { batchUpload } from "./batch-upload";

const [opening, switchRow] = decodeBanners(banners).filter(
  (row) => row.patchVersion === "4.0" && row.cardPoolType === 1
);
if (!(opening && switchRow)) {
  throw new Error("Missing 4.0 phases");
}
const bundle = {
  entities: {
    resonators: opening.featuredIds.map((id) => ({ id })),
    weapons: [],
  },
};

test.each([
  { sourceUrl: undefined },
  { sourceUrl: "https://example.org/en/main/news/detail/6027" },
  { featuredIds: [999_999] },
  { endsAt: opening.startsAt - 1 },
])("rejects invalid banner %o", (change) => {
  expect(() => checkBanners([{ ...opening, ...change }], bundle, [])).toThrow();
});

test("rejects overlapping items regardless of order and duplicate Convex keys", () => {
  const other = { ...opening, featuredIds: opening.featuredIds.toReversed() };
  expect(() =>
    checkBanners(
      [opening, { ...other, startsAt: opening.startsAt + 1 }],
      bundle,
      []
    )
  ).toThrow("Overlapping");
  expect(() => checkBanners([opening, other], bundle, [])).toThrow("Duplicate");
});

test("rejects different featured sets that overlap only after regional conversion", () => {
  const next = {
    ...switchRow,
    startsAt: opening.endsAt,
    startsBasis: "utc",
  };
  const resonators = [...opening.featuredIds, ...next.featuredIds].map(
    (id) => ({ id })
  );
  expect(() =>
    checkBanners([opening, next], { entities: { resonators, weapons: [] } }, [])
  ).toThrow("Overlapping");
});

test.each([
  ["America", 15],
  ["Europe", 9],
  ["Asia", 2],
] as const)(
  "4.0 opens worldwide and switches at local 10:00 in %s",
  (region, hour) => {
    const server = servers.find((entry) => entry.region === region);
    if (!server) {
      throw new Error(region);
    }
    const offset = server.utcOffsetMinutes;
    const transition = Date.UTC(2027, 0, 14, hour);
    expect(interval(opening, offset)).toEqual({
      start: Date.UTC(2026, 11, 22, 3),
      end: transition,
    });
    expect(interval(switchRow, offset).start).toBe(transition);
  }
);

test("reports the stale key and posts only the confirmed history across a gap", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const old = { ...opening, startsAt: opening.startsAt - 1 };
  const bodies: string[] = [];
  vi.stubGlobal("fetch", async (request: Request) => {
    bodies.push(await request.text());
    return new Response("ok");
  });
  try {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-03-01T00:00:00Z"));
    const rows = checkBanners([opening], bundle, [old]);
    expect(warn).toHaveBeenCalledWith(expect.any(String), {
      cardPoolType: 1,
      startsAt: old.startsAt,
    });
    await Effect.runPromise(
      uploadBanners(
        rows,
        batchUpload(
          (path, body) =>
            new Request(`https://example.invalid/api/ingest/${path}`, {
              method: "POST",
              body,
            })
        )
      )
    );
    expect(bodies).toHaveLength(1);
    const value = JSON.parse(bodies.join(""));
    expect(validate(batch, value) && wellFormed(value)).toBe(true);
    expect(value).toEqual({ table: "banners", rows: [opening] });
  } finally {
    warn.mockRestore();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
