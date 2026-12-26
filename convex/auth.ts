import type { GenericCtx } from "@convex-dev/better-auth";
import { createClient } from "@convex-dev/better-auth";
import { convex } from "@convex-dev/better-auth/plugins";
import { betterAuth } from "better-auth/minimal";
import { components } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import { env } from "./_generated/server";
import authConfig from "./auth.config";

export const authComponent = createClient<DataModel>(components.betterAuth);

const webOrigin = /^https?:\/\//u;

function provider(clientId?: string, clientSecret?: string) {
  return clientId?.trim() && clientSecret?.trim()
    ? { clientId, clientSecret }
    : undefined;
}

export function authOptions(ctx: GenericCtx<DataModel>) {
  const baseURL = env.SITE_URL;
  const secret = env.BETTER_AUTH_SECRET;
  if (
    !baseURL ||
    baseURL.includes("*") ||
    !URL.canParse(baseURL) ||
    new URL(baseURL).origin !== baseURL ||
    !webOrigin.test(baseURL) ||
    !secret ||
    secret.length < 32
  ) {
    throw new Error("Invalid authentication configuration");
  }
  const discord = provider(env.DISCORD_CLIENT_ID, env.DISCORD_CLIENT_SECRET);
  const github = provider(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET);
  const google = provider(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
  return {
    baseURL,
    secret,
    trustedOrigins: [baseURL],
    database: authComponent.adapter(ctx),
    socialProviders: {
      ...(discord && { discord }),
      ...(github && { github }),
      ...(google && { google }),
    },
    plugins: [convex({ authConfig })],
  };
}

export function createAuth(ctx: GenericCtx<DataModel>) {
  return betterAuth(authOptions(ctx));
}

export async function requireUserId(ctx: GenericCtx<DataModel>) {
  return (await authComponent.getAuthUser(ctx))._id;
}
