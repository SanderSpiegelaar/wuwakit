import { afterEach, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import { setup } from "./test.setup";

const userId = "!BACK-09-SYNTHETIC-ONLY!" as const;
const { step, run, page } = internal.measure;
afterEach(() => vi.unstubAllEnvs());

test("BACK-09 refuses other deployments and other tenants, even on cleanup", async () => {
  const t = setup();
  vi.stubEnv("CONVEX_CLOUD_URL", "https://prod.convex.cloud");
  await expect(
    t.mutation(step, { userId, operation: "pair", offset: 0 })
  ).rejects.toThrow("hearty-robin");
  vi.stubEnv(
    "CONVEX_CLOUD_URL",
    "https://hearty-robin-567.eu-west-1.convex.cloud"
  );
  const foreign = "alice" as typeof userId;
  for (const operation of ["pair", "diff", "unpair", "clear"] as const) {
    // biome-ignore lint/performance/noAwaitInLoops: test each boundary independently.
    await expect(
      t.mutation(step, { userId: foreign, operation, offset: 0 })
    ).rejects.toThrow();
  }
  await expect(
    t.action(run, { userId: foreign, phase: "cleanup" })
  ).rejects.toThrow();
  await expect(
    t.query(page, { userId: foreign, numItems: 100, cursor: null })
  ).rejects.toThrow();
  const id = await t.run((ctx) =>
    ctx.db.insert("syncTokens", {
      userId: "alice",
      tokenHash: "!BACK-09-NOT-A-TOKEN!",
      createdAt: 1,
      deviceName: "other",
    })
  );
  await expect(
    t.mutation(step, { userId, operation: "diff", offset: 0 })
  ).rejects.toThrow("Foreign device");
  await expect(t.action(run, { userId, phase: "cleanup" })).rejects.toThrow(
    "Foreign device"
  );
  expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
    userId: "alice",
  });
});

test("BACK-09 recovers interrupted uploads, refreshes the first page and clears only its rows", async () => {
  vi.stubEnv(
    "CONVEX_CLOUD_URL",
    "https://hearty-robin-567.eu-west-1.convex.cloud"
  );
  const t = setup();
  const other = await t.run((ctx) =>
    ctx.db.insert("echoes", {
      userId: "alice",
      updatedAt: 1,
      instanceId: "other",
      echoId: 10,
    })
  );
  await t.mutation(step, { userId, operation: "pair", offset: 0 });
  await t.mutation(step, { userId, operation: "diff", offset: 0 });
  const cleanup = () => t.action(run, { userId, phase: "cleanup" });
  await cleanup();
  const { samples } = await t.action(run, { userId, phase: "upload" });
  expect(
    samples
      .filter((s) => s.operation === "diff")
      .reduce((n, s) => n + s.count, 0)
  ).toBe(3350);
  expect(samples.filter((s) => s.operation === "pulls")).toHaveLength(20);
  const first = async () =>
    JSON.parse(await t.query(page, { userId, cursor: null, numItems: 100 }));
  expect(await first()).toMatchObject({ count: 100, locked: true });
  await t.action(run, { userId, phase: "edit" });
  expect(await first()).toMatchObject({ locked: false });
  const cleared = await cleanup();
  expect(cleared.samples.map((s) => s.count)).toEqual([
    0,
    ...new Array(6).fill(500),
    300,
    50,
    1,
    ...new Array(10).fill(500),
    0,
  ]);
  await t.run(async (ctx) => {
    expect(await ctx.db.get(other)).toMatchObject({ userId: "alice" });
    expect(await ctx.db.query("syncBatches").first()).toBeNull();
    expect(await ctx.db.query("syncTokens").first()).toBeNull();
  });
}, 30_000);
