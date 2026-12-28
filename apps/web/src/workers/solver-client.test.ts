// @effect-diagnostics unstableApiUsage:off
import { Effect } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { expect, test, vi } from "vitest";
import type { Input, Step } from "./solver-client";
import { progress, solverClient } from "./solver-client";
import { sample } from "./tuning-example";

const patch = { version: "4.0.0-1", hash: "abc" };
const input: Input = {
  account: "{}",
  requested: [1306],
  request: { kind: "tune", instanceId: "1", costLimit: 12, shortlist: null },
};
const done: Step = { result: { outcome: "fullyTuned" }, gaps: [] };

async function fixture(request: Input["request"] = input.request) {
  let resolveStep: (value: Step) => void = () => undefined;
  const pending = new Promise<Step>((resolve) => {
    resolveStep = resolve;
  });
  const registry = AtomRegistry.make();
  registry.mount(progress("row"));
  const worker = {
    loadBundle: vi.fn(async (bytes: ArrayBuffer) => bytes),
    pity: vi.fn(),
    tuningOdds: vi.fn(),
    start: vi
      .fn(async (): Promise<Step> => done)
      .mockResolvedValueOnce({ progress: 42 }),
    step: vi.fn(() => pending),
    cancel: vi.fn(async () => undefined),
    terminate: vi.fn(),
  };
  const connect = vi.fn((_crash: () => void) => worker);
  const client = solverClient(connect);
  const candidate = await client.prepare(new ArrayBuffer(8));
  candidate.worker.activate(patch);
  const controller = new AbortController();
  const run = (key = "row") =>
    Effect.runPromise(
      client.solve(key, patch, { ...input, request }, registry),
      {
        signal: controller.signal,
      }
    );
  const first = run().catch((error: Error) => error.message);
  await vi.waitUntil(() => worker.step.mock.calls.length > 0);
  return {
    client,
    first,
    run,
    worker,
    controller,
    connect,
    pending,
    resolveStep,
    registry,
    candidate,
  };
}

test("a superseded result cannot replace the latest or advance another calculation", async () => {
  const { first, run, pending, resolveStep, worker, registry } =
    await fixture();
  const other = run("squad");
  expect(await run()).toEqual(done);
  expect(await first).toContain("Superseded");
  expect(await other).toEqual(done);
  resolveStep({ result: { outcome: "noTuningData" }, gaps: [] });
  await pending;
  expect(worker.step).toHaveBeenCalledTimes(1);
  expect(registry.get(progress("row"))).toBeNull();
});

test("interrupt cancels the Rust cursor and clears progress", async () => {
  const { controller, first, worker, registry } = await fixture();
  expect(registry.get(progress("row"))).toBe(42);
  controller.abort();
  await first;
  expect(worker.cancel).toHaveBeenCalledOnce();
  expect(registry.get(progress("row"))).toBeNull();
});

test("a crash rejects pending work and the next request restores the verified bundle", async () => {
  const { connect, first, run, worker } = await fixture();
  connect.mock.calls[0]?.[0]();
  expect(await first).toContain("crashed");
  expect(await run()).toEqual(done);
  expect(connect).toHaveBeenCalledTimes(2);
  expect(worker.loadBundle).toHaveBeenCalledTimes(2);
});

test("a new version with identical bytes invalidates old requests", async () => {
  const { candidate, first, run } = await fixture();
  candidate.worker.activate({ ...patch, version: "4.0.0-2" });
  expect(await first).toContain("Bundle changed");
  await expect(run()).rejects.toThrow("Bundle unavailable");
});

test("a Rust panic or a failed cancel replaces the worker", async () => {
  const { client, connect, controller, first, registry, worker } =
    await fixture();
  worker.cancel.mockRejectedValueOnce(new Error("recursive use of an object"));
  controller.abort();
  await first;
  await vi.waitUntil(() => worker.terminate.mock.calls.length > 0);
  worker.start.mockRejectedValueOnce(
    Object.assign(new Error("unreachable"), { name: "RuntimeError" })
  );
  const retry = () =>
    Effect.runPromise(client.solve("row", patch, input, registry));
  await expect(retry()).rejects.toThrow("crashed");
  expect(await retry()).toEqual(done);
  expect(connect).toHaveBeenCalledTimes(3);
});

test("stopping a team search returns the best assignment from the running cursor", async () => {
  const { client, worker, resolveStep, first } = await fixture({
    kind: "teamSearch",
    squads: [],
  });
  const partial = {
    result: {
      outcome: "found" as const,
      squads: [],
      loadouts: [],
      weightedDps: 0,
    },
    gaps: [],
  };
  worker.step.mockResolvedValueOnce(partial);
  client.stopTeamSearch("row");
  resolveStep({ progress: 43 });
  expect(await first).toEqual(partial);
  expect(worker.step).toHaveBeenLastCalledWith(true);
});

test("pity reads the verified bundle without disturbing a running search", async () => {
  const { client, worker, controller, first } = await fixture();
  const state = {
    cardPoolType: 1,
    pity: 34,
    pityExact: false,
    guaranteed: null,
  };
  worker.pity.mockResolvedValue(state);
  expect(await Effect.runPromise(client.pity(patch, "{}"))).toEqual(state);
  expect(worker.pity).toHaveBeenCalledWith("{}");
  expect(worker.cancel).not.toHaveBeenCalled();
  controller.abort();
  await first;
});

test("a worker crash fails an unanswered pity call", async () => {
  const { client, worker, connect, first } = await fixture();
  worker.pity.mockReturnValue(new Promise(() => undefined));
  const answer = Effect.runPromise(Effect.flip(client.pity(patch, "{}")));
  await vi.waitUntil(() => worker.pity.mock.calls.length > 0);
  connect.mock.calls[0]?.[0]();
  expect((await answer).message).toBe("Pity unavailable");
  await first;
});

test("tuning odds leave a running search on the same step", async () => {
  const { client, worker, resolveStep, first } = await fixture();
  const request = { level: 5, current: [], wanted: ["crit_rate" as const] };
  worker.tuningOdds.mockResolvedValue(sample);
  expect(await Effect.runPromise(client.tuningOdds(patch, request))).toEqual(
    sample
  );
  expect(worker.tuningOdds).toHaveBeenCalledWith(request);
  expect(worker.cancel).not.toHaveBeenCalled();
  resolveStep(done);
  expect(await first).toEqual(done);
  expect(worker.start).toHaveBeenCalledOnce();
});

test("foreground work interrupts a Tune and retries it after the cursor is free", async () => {
  const { client, first, worker, registry, resolveStep } = await fixture();
  const review = { ...input, request: null };
  const foreground = Effect.runPromise(
    client.solve("import", patch, review, registry)
  );
  expect(registry.get(progress("row"))).toBeNull();
  await foreground;
  resolveStep({ result: { outcome: "noTuningData" }, gaps: [] });
  expect(await first).toEqual(done);
  expect(worker.cancel).toHaveBeenCalledOnce();
  expect(worker.start.mock.calls).toEqual([[input], [review], [input]]);
});

test("a queued import passes a waiting Tune without cancelling the active build", async () => {
  const search = {
    kind: "search" as const,
    resonatorId: 1306,
    scenario: null,
    stage: null,
    costLimit: 12,
    energyRegenFloorPct: null,
    critRateFloorPct: null,
    include: [],
    exclude: [],
    shortlist: 16,
  };
  const { client, worker, registry, resolveStep, first } =
    await fixture(search);
  const tune = Effect.runPromise(client.solve("bag", patch, input, registry));
  const review = { ...input, request: null };
  const inspect = Effect.runPromise(
    client.solve("review", patch, review, registry)
  );
  resolveStep(done);
  await Promise.all([first, tune, inspect]);
  expect(worker.cancel).not.toHaveBeenCalled();
  expect(worker.start.mock.calls).toEqual([
    [{ ...input, request: search }],
    [review],
    [input],
  ]);
});
