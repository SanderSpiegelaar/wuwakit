/// <reference types="vite/client" />
import { register } from "@convex-dev/better-auth/test";
import type { TestConvex } from "convex-test";
import { convexTest } from "convex-test";
import { components } from "./_generated/api";
import schema from "./schema";

export function setup(transactionLimits = false) {
  const t = convexTest({
    schema,
    modules: import.meta.glob("./**/*.{ts,js}"),
    transactionLimits,
  });
  register(t);
  return t;
}

export async function asUser(t: TestConvex<typeof schema>, name: string) {
  const identity = await t.run(async (ctx) => {
    const { create } = components.betterAuth.adapter;
    const now = Date.now();
    const timestamps = { createdAt: now, updatedAt: now };
    const user = await ctx.runMutation(create, {
      input: {
        model: "user",
        data: {
          ...timestamps,
          name,
          email: `${name}@example.test`,
          emailVerified: true,
        },
      },
    });
    const session = await ctx.runMutation(create, {
      input: {
        model: "session",
        data: {
          ...timestamps,
          userId: user._id,
          token: crypto.randomUUID(),
          expiresAt: now + 60_000,
        },
      },
    });
    return { subject: user._id, sessionId: session._id };
  });
  return t.withIdentity(identity);
}
