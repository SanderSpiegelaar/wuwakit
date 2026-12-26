import { expect, test } from "vitest";
import { envSchema } from "./env";

const env = {
  CONVEX_SITE_URL: "https://example.convex.site",
  INGEST_API_SECRET: "secret",
  R2_ACCOUNT_ID: "account",
  R2_ACCESS_KEY_ID: "key",
  R2_SECRET_ACCESS_KEY: "secret",
  R2_BUCKET_NAME: "wuwakit-assets",
  R2_PUBLIC_URL: "https://cdn.wuwakit.com",
};

test("accepts a complete environment without the optional token", () => {
  expect(envSchema.safeParse(env).success).toBe(true);
});

test("rejects a secret left blank in .env", () => {
  const result = envSchema.safeParse({ ...env, INGEST_API_SECRET: "" });
  expect(result.error?.issues[0]?.path).toEqual(["INGEST_API_SECRET"]);
});
