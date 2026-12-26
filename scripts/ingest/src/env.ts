import { Config, Schema } from "effect";

const secret = (name: string) =>
  Config.schema(Schema.RedactedFromValue(Schema.NonEmptyString), name);

/** Everything ingest reads from the environment. Keys match `.env.example`. */
export const ingestConfig = Config.all({
  convexSiteUrl: Config.URL("CONVEX_SITE_URL"),
  githubToken: Config.option(Config.Redacted("GITHUB_TOKEN")),
  ingestApiSecret: secret("INGEST_API_SECRET"),
  r2AccessKeyId: secret("R2_ACCESS_KEY_ID"),
  r2AccountId: Config.NonEmptyString("R2_ACCOUNT_ID"),
  r2BucketName: Config.NonEmptyString("R2_BUCKET_NAME"),
  r2PublicUrl: Config.URL("R2_PUBLIC_URL"),
  r2SecretAccessKey: secret("R2_SECRET_ACCESS_KEY"),
});
