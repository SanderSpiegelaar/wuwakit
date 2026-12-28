import type { Infer } from "convex/values";
import { v } from "convex/values";
import { literals } from "convex-helpers/validators";
import { internal } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";
import {
  env,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { echoPage, IMPORT_LIMIT, saveImport } from "./account";
import { clearPairingStep, resolveDevice } from "./devices";
import { parsePulls } from "./pulls";
import { parseDiff } from "./sync";

const userId = "!BACK-09-SYNTHETIC-ONLY!";
const tenant = { userId: v.literal(userId) };
// Not a SHA-256 digest, so no HTTP bearer token resolves to this device.
const tokenHash = "!BACK-09-NOT-A-TOKEN!";

function devOnly() {
  if (
    env.CONVEX_CLOUD_URL !== "https://hearty-robin-567.eu-west-1.convex.cloud"
  ) {
    throw new Error("BACK-09 requires hearty-robin-567");
  }
}

function change(n: number, locked: boolean) {
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  if (n >= 3300) {
    const resonatorId = n - 3299;
    return {
      op: "upsert",
      kind: "resonator",
      id: String(resonatorId),
      record: {
        resonatorId,
        level: 90,
        ascension: 6,
        resonanceChain: 2,
        forte: {
          normal: 10,
          skill: 10,
          circuit: 10,
          liberation: 10,
          intro: 10,
        },
        inherentSkills: [true, true],
        minorNodes: new Array(8).fill(true),
      },
    };
  }
  if (n >= 3000) {
    return {
      op: "upsert",
      kind: "weapon",
      id,
      record: {
        instanceId: id,
        weaponId: 20,
        level: 90,
        ascension: 6,
        rank: 1,
        equippedBy: null,
      },
    };
  }
  return {
    op: "upsert",
    kind: "echo",
    id,
    record: {
      instanceId: id,
      echoId: 10,
      sonataId: 1,
      cost: 4,
      rarity: 5,
      level: 25,
      mainStat: { key: "crit_rate", value: 22 },
      substats: [
        { key: "crit_dmg", value: 15 },
        { key: "atk_pct", value: 8.6 },
        { key: "atk_flat", value: 40 },
        { key: "energy_regen", value: 9.2 },
        { key: "skill_dmg", value: 10.1 },
      ],
      fingerprint: "a".repeat(64),
      locked,
      discarded: false,
      equippedBy: null,
    },
  };
}

function history(offset: number) {
  const start = 1_780_000_000_000;
  return parsePulls({
    schemaVersion: 1,
    pulls: Array.from({ length: 250 }, (_, i) => ({
      pullHash: (offset + i).toString(16).padStart(64, "0"),
      cardPoolType: 1,
      resourceId: 1234,
      name: "Synthetic weapon",
      qualityLevel: 4,
      rawServerTime: "2026-06-01 12:00:00",
      timeOrdinal: offset + i,
      serverRegion: "EU",
      pulledAt: start,
    })),
    coverage:
      offset === 0 || offset === 4750
        ? [
            {
              cardPoolType: 1,
              oldestPullAt: start,
              lastImportAt: start + 1,
              lastImportOutcome: offset === 0 ? "in_progress" : "complete",
            },
          ]
        : [],
  });
}

const counter = v.object({ used: v.number(), remaining: v.number() });
const metrics = v.object({
  databaseQueries: counter,
  documentsRead: counter,
  documentsWritten: counter,
  bytesRead: counter,
  bytesWritten: counter,
});
async function snapshot(ctx: {
  meta: Pick<MutationCtx["meta"], "getTransactionMetrics">;
}) {
  const {
    databaseQueries,
    documentsRead,
    documentsWritten,
    bytesRead,
    bytesWritten,
  } = await ctx.meta.getTransactionMetrics();
  return {
    databaseQueries,
    documentsRead,
    documentsWritten,
    bytesRead,
    bytesWritten,
  };
}

async function unpair(ctx: MutationCtx) {
  const device = await resolveDevice(ctx, tokenHash);
  if (!device) {
    return;
  }
  if (device.userId !== userId) {
    throw new Error("Foreign device");
  }
  const receipts = await ctx.db
    .query("syncBatches")
    .withIndex("by_device_created", (q) => q.eq("deviceId", device._id))
    .take(250);
  if (
    receipts.some((row) => row.userId !== userId) ||
    receipts.length === 250
  ) {
    throw new Error("Unexpected receipts");
  }
  await Promise.all(receipts.map((row) => ctx.db.delete(row._id)));
  await ctx.db.delete(device._id);
}

const operation = literals(
  "pair",
  "diff",
  "pulls",
  "replace",
  "edit",
  "import",
  "unpair",
  "clear"
);
async function uploadBatch(
  ctx: MutationCtx,
  op: Infer<typeof operation>,
  offset: number
): Promise<number> {
  if (op === "pulls") {
    const data = history(offset);
    if ("error" in data) {
      throw new Error(data.error.message);
    }
    const response = await ctx.runMutation(internal.pulls.applyPulls, {
      tokenHash,
      ...data,
    });
    if (response?.inserted !== 250) {
      throw new Error("Incomplete pulls");
    }
    return response.inserted;
  }
  const length = op === "edit" ? 1 : Math.min(250, 3350 - offset);
  const data = parseDiff({
    schemaVersion: 1,
    patch: "synthetic",
    batchId: op + offset,
    changes: Array.from({ length }, (_, i) =>
      change(offset + i, op === "replace")
    ),
  });
  if ("error" in data) {
    throw new Error(JSON.stringify(data.error));
  }
  const response = await ctx.runMutation(internal.sync.applyDiff, {
    tokenHash,
    ...data,
  });
  if (response?.applied.length !== length) {
    throw new Error("Incomplete diff");
  }
  return length;
}

const result = v.object({ metrics, count: v.number(), guardBytes: v.number() });
export const step = internalMutation({
  args: { ...tenant, operation, offset: v.number() },
  returns: result,
  handler: async (
    ctx,
    { operation: op, offset }
  ): Promise<Infer<typeof result>> => {
    devOnly();
    let count = 0;
    if (op === "import") {
      // Replace changed Echoes in the populated bag after the subscription edit.
      const echoes = Array.from(
        { length: IMPORT_LIMIT },
        (_, n) => change(n, n === 0 || n >= 250).record
      );
      const { page: reviewed } = await echoPage(ctx, userId, {
        cursor: null,
        numItems: IMPORT_LIMIT,
      });
      count = await saveImport(ctx, userId, {
        reviewed,
        echoes,
        weapons: [],
        resonators: [],
      });
      if (count !== IMPORT_LIMIT) {
        throw new Error("Incomplete import");
      }
    } else if (op === "unpair") {
      await unpair(ctx);
    } else if (op === "clear") {
      count = await clearPairingStep(ctx, userId, false);
    } else if (op === "pair") {
      if (await resolveDevice(ctx, tokenHash)) {
        throw new Error("Device exists");
      }
      await ctx.db.insert("syncTokens", {
        userId,
        tokenHash,
        deviceName: userId,
        createdAt: Date.now(),
      });
    } else {
      if ((await resolveDevice(ctx, tokenHash))?.userId !== userId) {
        throw new Error("Foreign device");
      }
      const before = await snapshot(ctx);
      count = await uploadBatch(ctx, op, offset);
      const after = await snapshot(ctx);
      for (const key of Object.keys(before) as (keyof typeof before)[]) {
        after[key].used -= before[key].used;
        after[key].remaining += before[key].used;
      }
      return { metrics: after, count, guardBytes: before.bytesRead.used };
    }
    return { metrics: await snapshot(ctx), count, guardBytes: 0 };
  },
});

const sample = v.object({ ...result.fields, operation, ms: v.number() });
export const run = internalAction({
  args: { ...tenant, phase: literals("upload", "edit", "import", "cleanup") },
  returns: v.object({ deploymentClass: v.string(), samples: v.array(sample) }),
  handler: async (ctx, { phase }) => {
    devOnly();
    const samples: Infer<typeof sample>[] = [];
    async function measure(
      op: Infer<typeof operation>,
      offset = 0
    ): Promise<number> {
      const start = Date.now();
      const row = await ctx.runMutation(internal.measure.step, {
        userId,
        operation: op,
        offset,
      });
      samples.push({ ...row, operation: op, ms: Date.now() - start });
      return row.count;
    }
    if (phase === "cleanup") {
      await measure("unpair");
      // biome-ignore lint/performance/noAwaitInLoops: each step must see the previous commit.
      while (await measure("clear")) {
        // Stop on the first empty step.
      }
    } else if (phase === "upload") {
      await measure("pair");
      for (let n = 0; n < 3350; n += 250) {
        // biome-ignore lint/performance/noAwaitInLoops: measure serial desktop uploads.
        await measure("diff", n);
      }
      for (let n = 0; n < 5000; n += 250) {
        // biome-ignore lint/performance/noAwaitInLoops: coverage must arrive in order.
        await measure("pulls", n);
      }
      await measure("replace");
    } else {
      if (phase === "import") {
        await measure("unpair");
      }
      await measure(phase);
    }
    return {
      deploymentClass: (await ctx.meta.getDeploymentMetadata()).class,
      samples,
    };
  },
});

export const page = internalQuery({
  args: {
    ...tenant,
    numItems: literals(100, 250, 500),
    cursor: v.union(v.null(), v.string()),
  },
  returns: v.string(),
  handler: async (ctx, { cursor, numItems }) => {
    devOnly();
    const {
      page: echoes,
      isDone,
      continueCursor,
    } = await echoPage(ctx, userId, {
      cursor,
      numItems,
    });
    // One JSON string per CLI --watch line. Include the changed value so it emits a refresh.
    return JSON.stringify({
      cursor: isDone ? null : continueCursor,
      count: echoes.length,
      locked: echoes[0]?.locked,
      metrics: await snapshot(ctx),
    });
  },
});
