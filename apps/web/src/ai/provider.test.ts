import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import { streamProvider } from "./provider";

function mock(error?: Error, empty = false) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start", warnings: [] },
          ...(empty
            ? []
            : [
                { type: "text-start" as const, id: "1" },
                { type: "text-delta" as const, id: "1", delta: "one" },
              ]),
          ...(error ? [{ type: "error" as const, error }] : []),
          ...(empty
            ? []
            : [
                { type: "text-delta" as const, id: "1", delta: "two" },
                { type: "text-end" as const, id: "1" },
              ]),
          {
            type: "finish",
            finishReason: {
              unified: empty ? "length" : "stop",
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

test("forwards deltas in order", async () => {
  const parts: string[] = [];
  await Effect.runPromise(
    streamProvider(
      mock(),
      "prompt",
      (part) => parts.push(part),
      new AbortController().signal
    )
  );
  expect(parts).toEqual(["one", "two"]);
});

test("cancelling stops delivery and aborts the model request", async () => {
  const controller = new AbortController();
  const model = mock();
  const stop = vi.fn(() => controller.abort());
  const result = await Effect.runPromise(
    Effect.flip(streamProvider(model, "prompt", stop, controller.signal))
  );
  expect(result).toBe("Cancelled.");
  expect(stop).toHaveBeenCalledTimes(1);
  expect(model.doStreamCalls[0]?.abortSignal?.aborted).toBe(true);
});

test("interruptions expose only a safe message", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const model = mock(new Error("synthetic-secret"));
    const result = await Effect.runPromise(
      Effect.flip(
        streamProvider(model, "prompt", vi.fn(), new AbortController().signal)
      )
    );
    expect(result).toBe("The answer was interrupted. Try again.");
    expect(log).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});

test.each([
  [401, "API key"],
  [429, "rate limit"],
] as const)(
  "maps HTTP %i without retry or raw details",
  async (statusCode, message) => {
    const model = new MockLanguageModelV4({
      doStream: () =>
        Promise.reject(
          new APICallError({
            statusCode,
            message: "synthetic-secret",
            url: "https://mock.test",
            requestBodyValues: {},
          })
        ),
    });
    const result = await Effect.runPromise(
      Effect.flip(
        streamProvider(model, "prompt", vi.fn(), new AbortController().signal)
      )
    );
    expect(result).toContain(message);
    expect(result).not.toContain("synthetic-secret");
    expect(model.doStreamCalls).toHaveLength(1);
  }
);

test.each([
  new Error("stream failed"),
  new APICallError({
    statusCode: 200,
    message: "synthetic-secret",
    url: "https://mock.test",
    requestBodyValues: {},
  }),
  undefined,
])("accepted stream interrupted before text (%s)", async (error) => {
  const result = await Effect.runPromise(
    Effect.flip(
      streamProvider(
        mock(error, true),
        "prompt",
        vi.fn(),
        new AbortController().signal
      )
    )
  );
  expect(result).toBe("The answer was interrupted. Try again.");
});

test("a refused connection still explains origin blocking", async () => {
  const model = new MockLanguageModelV4({
    doStream: () => Promise.reject(new TypeError("fetch failed")),
  });
  expect(
    await Effect.runPromise(
      Effect.flip(
        streamProvider(model, "prompt", vi.fn(), new AbortController().signal)
      )
    )
  ).toContain("provider may block");
});
