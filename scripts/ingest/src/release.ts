import { S3Client } from "bun";
import { ConfigProvider, Effect, Redacted } from "effect";
import patch from "../patch.json";
import { activationConfig, publishConfig } from "./env";
import {
  activate,
  PublishError,
  poster,
  publish,
  snapshot,
  storage,
  versionPattern,
} from "./publish";

import { scannerFiles } from "./scanner";

const account = /^[a-f0-9]{32}$/u;
const local = /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/$/u;
const site = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)?\.convex\.site\/$/u;

const run = Effect.gen(function* () {
  const [command, ...args] = process.argv.slice(2);
  const version = command === "activate" ? args.shift() : patch.version;
  const prod =
    args.length === 2 &&
    args[0] === "--prod" &&
    args[1] === `--confirm-production=${version}`;
  if (
    !(version && versionPattern.test(version)) ||
    (args.length && !prod) ||
    (command !== "publish" && command !== "scanner" && command !== "activate")
  ) {
    return yield* new PublishError({
      message:
        "Expected publish, scanner or activate <version>. Production requires --prod --confirm-production=<version>",
    });
  }
  const env = ConfigProvider.fromEnv();
  const provider = prod ? ConfigProvider.nested(env, "PROD") : env;
  const { convexSiteUrl, ingestApiSecret } =
    yield* activationConfig.parse(provider);
  if (
    !site.test(convexSiteUrl.href) &&
    (prod || !local.test(convexSiteUrl.href))
  ) {
    return yield* new PublishError({ message: "Invalid Convex site" });
  }
  const post = poster(convexSiteUrl, Redacted.value(ingestApiSecret));
  if (command === "activate") {
    yield* activate({ post }, version);
    return version;
  }
  const config = yield* publishConfig.parse(provider);
  const publicUrl = config.r2PublicUrl;
  if (
    !(
      account.test(config.r2AccountId) &&
      (prod
        ? publicUrl.href === "https://cdn.wuwakit.com/"
        : local.test(publicUrl.href))
    )
  ) {
    return yield* new PublishError({
      message: "Check R2 account and public origin. Dev requires localhost",
    });
  }
  const release = yield* snapshot(version, prod);
  const scanner =
    command === "scanner"
      ? yield* scannerFiles(version, publicUrl, false)
      : undefined;
  const bucket = new S3Client({
    bucket: config.r2BucketName,
    endpoint: `https://${config.r2AccountId}.r2.cloudflarestorage.com`,
    region: "auto",
    accessKeyId: Redacted.value(config.r2AccessKeyId),
    secretAccessKey: Redacted.value(config.r2SecretAccessKey),
  });
  const object = storage((key, method) =>
    bucket.presign(key, { method, expiresIn: 300 })
  );
  yield* publish(release, { post, dev: !prod, publicUrl, object }, scanner);
  return version;
});

Effect.runPromise(run).then(
  (version) => console.log(`Activated ${version}`),
  (error: unknown) => {
    console.error(
      error instanceof PublishError
        ? error.message
        : "Release failed. Check configuration and dry-run output"
    );
    process.exitCode = 1;
  }
);
