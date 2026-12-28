import type { Validator } from "convex/values";
import { v } from "convex/values";
import { validate } from "convex-helpers/validators";
import type { ConveneCoverage } from "../packages/shared-types/src/generated/ConveneCoverage";
import type { ConvenePull } from "../packages/shared-types/src/generated/ConvenePull";
import type { PullsError } from "../packages/shared-types/src/generated/PullsError";
import type { PullsResponse } from "../packages/shared-types/src/generated/PullsResponse";
import { SYNC_BATCH_LIMIT } from "../packages/shared-types/src/generated/SYNC_BATCH_LIMIT";
import type { MutationCtx } from "./_generated/server";
import { internalMutation } from "./_generated/server";
import { resolveDevice } from "./devices";
import { conveneCoverage, convenePull } from "./schema";
import { digest, otherVersion, uint } from "./wos";

const envelope = v.object({
  schemaVersion: v.number(),
  pulls: v.array(v.any()),
  coverage: v.array(v.any()),
});

function shapeError(
  validator: Validator<unknown, "required", string>,
  value: unknown,
  path: string
): PullsError["error"] {
  return {
    code: validate(validator, value, { allowUnknownFields: true })
      ? "UNKNOWN_FIELD"
      : "INVALID_FIELD",
    path,
    message: "Invalid pulls request",
  };
}

const privateData = /https?:|player_id/iu;
function invalidPull(
  pull: ConvenePull,
  duplicate?: ConvenePull,
  previous?: ConvenePull
) {
  if (
    !digest.test(pull.pullHash) ||
    (duplicate &&
      Object.entries(duplicate).some(
        ([key, value]) => pull[key as keyof ConvenePull] !== value
      ))
  ) {
    return "pullHash";
  }
  if (!uint(pull.cardPoolType)) {
    return "cardPoolType";
  }
  if (!uint(pull.resourceId, 0xff_ff_ff_ff)) {
    return "resourceId";
  }
  if (!uint(pull.qualityLevel)) {
    return "qualityLevel";
  }
  // Bound stored text so a 500-row clearing step fits the read budget.
  for (const key of ["name", "rawServerTime", "serverRegion"] as const) {
    if (pull[key].length > 1024 || privateData.test(pull[key])) {
      return key;
    }
  }
  if (
    !Number.isSafeInteger(pull.pulledAt) ||
    (previous && previous.pulledAt > pull.pulledAt)
  ) {
    return "pulledAt";
  }
  if (
    !uint(pull.timeOrdinal, 0xff_ff_ff_ff) ||
    (previous?.pulledAt === pull.pulledAt &&
      (previous.timeOrdinal > pull.timeOrdinal ||
        (previous.timeOrdinal === pull.timeOrdinal &&
          previous.pullHash !== pull.pullHash)))
  ) {
    return "timeOrdinal";
  }
}

function invalidCoverage(row: ConveneCoverage) {
  if (!uint(row.cardPoolType)) {
    return "cardPoolType";
  }
  for (const key of ["lastImportAt", "oldestPullAt", "gapEndsAt"] as const) {
    if (row[key] !== undefined && !Number.isSafeInteger(row[key])) {
      return key;
    }
  }
}

export function parsePulls(
  input: unknown
): PullsError | { pulls: ConvenePull[]; coverage: ConveneCoverage[] } {
  if (input === undefined) {
    return {
      error: { code: "INVALID_JSON", path: "$", message: "Invalid JSON" },
    };
  }
  if (otherVersion(input)) {
    return {
      error: {
        code: "UNSUPPORTED_SCHEMA_VERSION",
        path: "schemaVersion",
        message: "Unsupported schema version",
      },
    };
  }
  if (!validate(envelope, input)) {
    return { error: shapeError(envelope, input, "$") };
  }
  if (input.pulls.length > SYNC_BATCH_LIMIT) {
    return {
      error: {
        code: "INVALID_FIELD",
        path: "pulls",
        message: `Expected at most ${SYNC_BATCH_LIMIT} pulls`,
      },
    };
  }
  if (input.coverage.length > 256) {
    return {
      error: {
        code: "INVALID_FIELD",
        path: "coverage",
        message: "Expected at most 256 pools",
      },
    };
  }
  const hashes = new Map<string, ConvenePull>();
  const newest = new Map<number, ConvenePull>();
  const pulls: ConvenePull[] = [];
  const coverage: ConveneCoverage[] = [];
  for (const [index, pull] of input.pulls.entries()) {
    if (!validate(convenePull, pull)) {
      return {
        list: "pulls",
        index,
        error: shapeError(convenePull, pull, "pulls"),
      };
    }
    const path = invalidPull(
      pull,
      hashes.get(pull.pullHash),
      newest.get(pull.cardPoolType)
    );
    if (path) {
      return {
        list: "pulls",
        index,
        error: {
          code: "INVALID_FIELD",
          path,
          message: "Invalid pull or pull order",
        },
      };
    }
    hashes.set(pull.pullHash, pull);
    newest.set(pull.cardPoolType, pull);
    pulls.push(pull);
  }
  for (const [index, row] of input.coverage.entries()) {
    if (!validate(conveneCoverage, row)) {
      return {
        list: "coverage",
        index,
        error: shapeError(conveneCoverage, row, "coverage"),
      };
    }
    const path = invalidCoverage(row);
    if (path) {
      return {
        list: "coverage",
        index,
        error: { code: "INVALID_FIELD", path, message: "Invalid coverage" },
      };
    }
    coverage.push(row);
  }
  return { pulls, coverage };
}

async function mergeCoverage(
  ctx: MutationCtx,
  userId: string,
  row: ConveneCoverage
) {
  const { cardPoolType, lastImportAt, lastImportOutcome } = row;
  const stored = await ctx.db
    .query("conveneCoverage")
    .withIndex("by_user_pool", (q) =>
      q.eq("userId", userId).eq("cardPoolType", cardPoolType)
    )
    .unique();
  if (
    stored &&
    (lastImportAt < stored.lastImportAt ||
      (lastImportOutcome === "failed" &&
        stored.lastImportOutcome === "in_progress") ||
      (lastImportAt === stored.lastImportAt &&
        stored.lastImportOutcome === "complete" &&
        lastImportOutcome !== "complete"))
  ) {
    return;
  }

  let oldestPullAt = stored?.oldestPullAt;
  let gapEndsAt = stored?.gapEndsAt;
  if (row.gapEndsAt !== undefined) {
    gapEndsAt = Math.max(gapEndsAt ?? row.gapEndsAt, row.gapEndsAt);
  }
  if (lastImportOutcome !== "failed" && row.oldestPullAt !== undefined) {
    oldestPullAt = Math.min(oldestPullAt ?? row.oldestPullAt, row.oldestPullAt);
  }
  if (lastImportOutcome !== "failed" && stored?.lastImportAt !== lastImportAt) {
    const newest = await ctx.db
      .query("convenePulls")
      .withIndex("by_user_pool", (q) =>
        q.eq("userId", userId).eq("cardPoolType", cardPoolType)
      )
      .order("desc")
      .first();
    if (
      newest &&
      (row.oldestPullAt === undefined || row.oldestPullAt > newest.pulledAt)
    ) {
      const gap = row.oldestPullAt ?? lastImportAt;
      gapEndsAt = Math.max(gapEndsAt ?? gap, gap);
    }
  }
  const next = {
    userId,
    cardPoolType,
    lastImportAt,
    lastImportOutcome,
    oldestPullAt,
    gapEndsAt,
  };
  if (stored) {
    await ctx.db.patch("conveneCoverage", stored._id, next);
  } else {
    await ctx.db.insert("conveneCoverage", next);
  }
}

export const applyPulls = internalMutation({
  args: {
    tokenHash: v.string(),
    pulls: v.array(convenePull),
    coverage: v.array(conveneCoverage),
  },
  returns: v.union(
    v.null(),
    v.object({ inserted: v.number(), existing: v.number() })
  ),
  handler: async (
    ctx,
    { tokenHash, pulls, coverage }
  ): Promise<PullsResponse | null> => {
    const device = await resolveDevice(ctx, tokenHash);
    if (!device) {
      return null;
    }
    const { userId } = device;
    for (const row of coverage) {
      // biome-ignore lint/performance/noAwaitInLoops: repeated pool updates must see prior outcomes.
      await mergeCoverage(ctx, userId, row);
    }
    let inserted = 0;
    for (const pull of pulls) {
      // biome-ignore lint/performance/noAwaitInLoops: exact repeats must see earlier inserts.
      const existing = await ctx.db
        .query("convenePulls")
        .withIndex("by_user_hash", (q) =>
          q.eq("userId", userId).eq("pullHash", pull.pullHash)
        )
        .unique();
      if (!existing) {
        await ctx.db.insert("convenePulls", { ...pull, userId });
        inserted += 1;
      }
    }
    await ctx.db.patch("syncTokens", device._id, { lastUsedAt: Date.now() });
    return { inserted, existing: pulls.length - inserted };
  },
});
