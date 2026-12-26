import { ConfigProvider, Effect, Option } from "effect";
import { expect, test } from "vitest";
import { ingestConfig } from "./env";

const env = {
  CONVEX_SITE_URL: "https://example.convex.site",
  INGEST_API_SECRET: "secret",
  R2_ACCESS_KEY_ID: "key",
  R2_ACCOUNT_ID: "account",
  R2_BUCKET_NAME: "wuwakit-assets",
  R2_PUBLIC_URL: "https://cdn.wuwakit.com",
  R2_SECRET_ACCESS_KEY: "secret-key",
};

const parse = (values: Record<string, string>) =>
  Effect.runPromise(
    ingestConfig.parse(ConfigProvider.fromEnv({ env: values }))
  );

test("accepts a complete environment without the optional token", async () => {
  const config = await parse(env);
  expect(Option.isNone(config.githubToken)).toBe(true);
});

test("accepts the optional token left blank in .env", async () => {
  const config = await parse({ ...env, GITHUB_TOKEN: "" });
  expect(Option.isNone(config.githubToken)).toBe(true);
});

test("rejects a secret left blank in .env", async () => {
  await expect(parse({ ...env, INGEST_API_SECRET: "" })).rejects.toThrow(
    "INGEST_API_SECRET"
  );
});

test("never prints a secret", async () => {
  const config = await parse(env);
  expect(JSON.stringify(config)).not.toContain("secret-key");
});
