import { ConfigProvider, Effect, Redacted } from "effect";
import { runCycles } from "./cycles";
import { activationConfig } from "./env";
import { poster, send } from "./publish";

export function cycleUpload(post: ReturnType<typeof poster>) {
  return (body: string) => send(() => post("batch", body));
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  const prod =
    args.length === 2 &&
    args[0] === "--prod" &&
    args[1] === "--confirm-production=cycles";
  if (args.length && !prod) {
    throw new Error("Production requires --prod --confirm-production=cycles");
  }
  const env = ConfigProvider.fromEnv();
  const { convexSiteUrl, ingestApiSecret } = await Effect.runPromise(
    activationConfig.parse(prod ? ConfigProvider.nested(env, "PROD") : env)
  );
  if (
    !/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)?\.convex\.site\/$/u.test(
      convexSiteUrl.href
    ) &&
    (prod ||
      !/^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/$/u.test(convexSiteUrl.href))
  ) {
    throw new Error("Invalid Convex site");
  }
  const post = poster(convexSiteUrl, Redacted.value(ingestApiSecret));
  await runCycles(cycleUpload(post));
}
