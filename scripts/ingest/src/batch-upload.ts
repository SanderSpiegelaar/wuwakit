import { ConfigProvider, Effect, Redacted } from "effect";
import { activationConfig, isConvexSite } from "./env";
import { poster, send } from "./publish";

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
  if (!isConvexSite(convexSiteUrl, prod)) {
    throw new Error("Invalid Convex site");
  }
  const post = poster(convexSiteUrl, Redacted.value(ingestApiSecret));
  return batchUpload(post);
}
