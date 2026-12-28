import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { Effect } from "effect";
import { expect, test } from "vitest";
import type { AccountDiagnostic } from "../../../../packages/shared-types/src/generated/AccountDiagnostic";
import type { GameDataBundle } from "../../../../packages/shared-types/src/generated/GameDataBundle";
import bundle from "../../../../tests/golden/bundle/valid.json";
import complete from "../../../../tests/golden/diagnostic/complete.json";
import { streamAnswer } from "./answer";

const hidden = /^Section hidden/u;

function mock(elements: unknown[], interrupted = false) {
  const json = JSON.stringify({ elements });
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        initialDelayInMs: null,
        chunkDelayInMs: null,
        chunks: [
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "1" },
          {
            type: "text-delta",
            id: "1",
            delta: interrupted ? `${json.slice(0, -2)},{"heading":"cut` : json,
          },
          { type: "text-end", id: "1" },
          {
            type: "finish",
            finishReason: {
              unified: interrupted ? "length" : "stop",
              raw: undefined,
            },
            usage: {
              inputTokens: {
                total: 1,
                noCache: 1,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: { total: 2, text: 2, reasoning: undefined },
            },
          },
        ],
      }),
    }),
  });
}

function answer(
  model: MockLanguageModelV4,
  diagnostic: AccountDiagnostic = complete as AccountDiagnostic
) {
  const shown: string[] = [];
  const request = streamAnswer(
    model,
    "weekly farming plan",
    diagnostic,
    bundle.entities as unknown as GameDataBundle["entities"],
    (section) => shown.push(section),
    new AbortController().signal
  );
  return { shown, request };
}

test("truncation retains complete sections and reports interruption", async () => {
  const { shown, request } = answer(
    mock(
      [
        {
          upgrade: "budget.schedule[0]",
          reasons: ["budget.schedule[0].waveplates"],
        },
      ],
      true
    )
  );
  expect(await Effect.runPromise(Effect.flip(request))).toBe(
    "The answer was interrupted. Try again."
  );
  expect(shown[0]).toContain("40 Waveplates");
});

test("a structured request preserves provider errors without raw details", async () => {
  const model = new MockLanguageModelV4({
    doStream: () =>
      Promise.reject(
        new APICallError({
          statusCode: 429,
          message: "private details",
          url: "https://mock.test",
          requestBodyValues: {},
        })
      ),
  });
  const { request } = answer(model);
  expect(await Effect.runPromise(Effect.flip(request))).toBe(
    "Provider rate limit reached. Try again later."
  );
});

test("schema violations never reach the section callback", async () => {
  const { shown, request } = answer(
    mock([
      { heading: "Review", parts: [{ text: "trust me", ref: "budget.days" }] },
    ])
  );
  expect(await Effect.runPromise(Effect.flip(request))).toContain(
    "interrupted"
  );
  expect(shown).toEqual([]);
});

async function plannerReply(
  action: "weekly farming plan" | "Echo bag cleanup" | "Pull advice",
  items: unknown[],
  data = complete as AccountDiagnostic
) {
  const shown: string[] = [];
  await Effect.runPromise(
    streamAnswer(
      mock(items),
      action,
      data,
      bundle.entities as unknown as GameDataBundle["entities"],
      (section) => shown.push(section),
      new AbortController().signal
    )
  );
  return shown;
}
test("farming binds reasons to the scheduled upgrade and rejects free text", async () => {
  const upgrade = "budget.schedule[0]";
  const results = await plannerReply("weekly farming plan", [
    {
      upgrade,
      reasons: [`${upgrade}.waveplates`, "waveplateRoiRanking[0].rank"],
    },
    { upgrade, reasons: ["budget.schedule[1].waveplates"] },
    { upgrade: "budget.schedule[90]", reasons: [] },
    { upgrade, reasons: ["Invented DPS"] },
  ]);
  expect(results[0]).toContain("40 Waveplates");
  expect(results[0]).toContain("Rank 1");
  expect(results.slice(1).every((row) => hidden.test(row))).toBe(true);
  await expect(
    plannerReply("weekly farming plan", [
      { upgrade, reasons: [], text: "Burn gear" },
    ])
  ).rejects.toBeDefined();
});
test("cleanup accepts only fixed actions and same-candidate reasons", async () => {
  const candidate = "topUnrolledEchoCandidates[0]";
  const result = await plannerReply("Echo bag cleanup", [
    {
      candidate,
      action: "keep",
      reasons: [`${candidate}.fullTuning.upgradeProbability`],
    },
    {
      candidate,
      action: "keep",
      reasons: ["topUnrolledEchoCandidates[1].level"],
    },
  ]);
  expect(result[0]).toContain("Keep");
  expect(result[1]).toMatch(hidden);
});
test("cleanup refuses arbitrary prose even about locked Echoes", async () => {
  expect(
    await plannerReply("Echo bag cleanup", [
      { heading: "Review", parts: [{ text: "Burn the locked Echo for EXP" }] },
    ]).catch(() => [])
  ).toEqual([]);
});
test("no baseline has no best fit name or reference", async () => {
  const data = structuredClone(complete) as AccountDiagnostic;
  const row = data.topUnrolledEchoCandidates?.[0];
  if (!row) {
    throw new Error("Missing Echo");
  }
  row.fullTuning = {
    noBaseline: true,
    estimated: false,
    expectedEchoExp: 0,
    expectedTuners: 0,
    echoExpEstimated: false,
    shortlistTruncated: false,
  };
  const result = await plannerReply(
    "Echo bag cleanup",
    ["level", "bestFit"].map((key) => ({
      candidate: "topUnrolledEchoCandidates[0]",
      action: "keep",
      reasons: [`topUnrolledEchoCandidates[0].${key}`],
    })),
    data
  );
  expect(result[0]).not.toContain("best for");
  expect(result[1]).toMatch(hidden);
});
test("a locked Echo can still be the next one to tune", async () => {
  const data = structuredClone(complete) as AccountDiagnostic;
  const [row] = data.topUnrolledEchoCandidates ?? [];
  if (!row) {
    throw new Error("Missing Echo");
  }
  const item = {
    candidate: "topUnrolledEchoCandidates[0]",
    action: "tuneNext",
    reasons: [],
  };
  row.locked = true;
  expect(await plannerReply("Echo bag cleanup", [item], data)).toEqual([
    "Echo candidate 1 · Tune next · Locked",
  ]);
  // biome-ignore lint/performance/noDelete: An absent field means the lock is unknown.
  delete row.locked;
  expect(await plannerReply("Echo bag cleanup", [item], data)).toEqual([
    "Echo candidate 1 · Tune next · Lock unknown, treated as locked",
  ]);
});

test("pulling now requires a current matching banner, missing target and reliable history", async () => {
  const data = structuredClone(complete) as AccountDiagnostic;
  const now = Date.now();
  const banner = {
    cardPoolType: 1,
    featuredIds: [1306],
    startsAt: now - 1000,
    endsAt: now + 60_000,
    startsBasis: "utc" as const,
    endsBasis: "utc" as const,
  };
  const pool = {
    cardPoolType: 1,
    pity: 12,
    pityExact: true,
    guaranteed: false,
  };
  data.conveneState = [pool];
  data.coverage.poolsWithGaps = [];
  data.confirmedBanners = [banner];
  const item = {
    target: "roster.targetIds[0]",
    pool: "conveneState[0]",
    action: "pullNow",
  };
  const results = await plannerReply(
    "Pull advice",
    [
      item,
      { ...item, action: "wait" },
      { ...item, target: "roster.ownedIds[0]" },
      { ...item, pool: "conveneState[2]" },
    ],
    data
  );
  expect(results[0]).toContain("Pull for Augusta");
  expect(results.slice(1).every((value) => hidden.test(value))).toBe(true);
  const invalid = [
    { confirmedBanners: [] },
    { confirmedBanners: [{ ...banner, endsAt: now }] },
    { confirmedBanners: [{ ...banner, startsAt: now + 50_000 }] },
    { confirmedBanners: [{ ...banner, cardPoolType: 2 }] },
    { confirmedBanners: [{ ...banner, featuredIds: [1204] }] },
    { roster: { ownedIds: [1306], targetIds: [1306] } },
    { conveneState: [{ ...pool, guaranteed: null }] },
    { conveneState: [{ ...pool, pityExact: false }] },
    { coverage: { ...data.coverage, poolsWithGaps: [1] } },
  ];
  await Promise.all(
    invalid.map(async (change) => {
      const [text] = await plannerReply("Pull advice", [item], {
        ...data,
        ...change,
      });
      expect(text).toMatch(hidden);
    })
  );
  await expect(
    plannerReply("Pull advice", [{ ...item, text: "invented" }], data)
  ).rejects.toBeDefined();
});
