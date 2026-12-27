import { ConfigProvider, Effect, Redacted } from "effect";
import { activationConfig } from "./env";
import { poster, send } from "./publish";

const site = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)?\.convex\.site\/$/u;

const local = /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/$/u;

export function batchUpload(post: ReturnType<typeof poster>) {
  return (body: string) => send(() => post("batch", body));
}

export async function configuredUpload(
  table: "cycles" | "banners",
  args: string[]
) {
  const confirmation = `--confirm-production=${table}`;
  const prod =
    args.length === 2 && args[0] === "--prod" && args[1] === confirmation;
  if (args.length && !prod) {
    throw new Error(`Production requires --prod ${confirmation}`);
  }
  const env = ConfigProvider.fromEnv();
  const { convexSiteUrl, ingestApiSecret } = await Effect.runPromise(
    activationConfig.parse(prod ? ConfigProvider.nested(env, "PROD") : env)
  );
  if (
    !site.test(convexSiteUrl.href) &&
    (prod || !local.test(convexSiteUrl.href))
  ) {
    throw new Error("Invalid Convex site");
  }
  const post = poster(convexSiteUrl, Redacted.value(ingestApiSecret));
  return batchUpload(post);
}
