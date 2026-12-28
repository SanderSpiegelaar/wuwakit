import { Config, Schema } from "effect";

const secret = (name: string) =>
  Config.schema(Schema.RedactedFromValue(Schema.NonEmptyString), name);

export const fetchConfig = Config.all({
  githubToken: Config.option(Config.Redacted("GITHUB_TOKEN")),
});

const site = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)?\.convex\.site\/$/u;
const local = /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/$/u;

export const isLocalOrigin = (url: URL) => local.test(url.href);

export const isConvexSite = (url: URL, prod: boolean) =>
  site.test(url.href) || (!prod && isLocalOrigin(url));

const activationFields = {
  convexSiteUrl: Config.URL("CONVEX_SITE_URL"),
  ingestApiSecret: secret("INGEST_API_SECRET"),
};
export const activationConfig = Config.all(activationFields);

export const publishConfig = Config.all({
  ...activationFields,
  r2AccessKeyId: secret("R2_ACCESS_KEY_ID"),
  r2AccountId: Config.NonEmptyString("R2_ACCOUNT_ID"),
  r2BucketName: Config.NonEmptyString("R2_BUCKET_NAME"),
  r2PublicUrl: Config.URL("R2_PUBLIC_URL"),
  r2SecretAccessKey: secret("R2_SECRET_ACCESS_KEY"),
});
