import { ConfigProvider, Effect, Option } from "effect";
import { expect, test } from "vitest";
import { fetchConfig, publishConfig } from "./env";

const env = {
  CONVEX_SITE_URL: "https://example.convex.site",
  INGEST_API_SECRET: "secret",
  R2_ACCESS_KEY_ID: "key",
  R2_ACCOUNT_ID: "account",
  R2_BUCKET_NAME: "wuwakit-assets",
  R2_PUBLIC_URL: "https://cdn.wuwakit.com",
  R2_SECRET_ACCESS_KEY: "secret-key",
};

const provider = (values: Record<string, string>) =>
  ConfigProvider.fromEnv({ env: values });

test("fetches without publishing credentials", async () => {
  const config = await Effect.runPromise(fetchConfig.parse(provider({})));
  expect(Option.isNone(config.githubToken)).toBe(true);
});

test("accepts the optional token left blank in .env", async () => {
  const config = await Effect.runPromise(
    fetchConfig.parse(provider({ GITHUB_TOKEN: "" }))
  );
  expect(Option.isNone(config.githubToken)).toBe(true);
});

test("rejects a secret left blank in .env", async () => {
  await expect(
    Effect.runPromise(
      publishConfig.parse(provider({ ...env, INGEST_API_SECRET: "" }))
    )
  ).rejects.toThrow("INGEST_API_SECRET");
});

test("never prints a secret", async () => {
  const config = await Effect.runPromise(publishConfig.parse(provider(env)));
  expect(JSON.stringify(config)).not.toContain("secret-key");
});
