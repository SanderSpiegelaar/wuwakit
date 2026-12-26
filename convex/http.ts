import { betterAuth } from "better-auth/minimal";
import { testUtils } from "better-auth/plugins";
import { httpRouter } from "convex/server";
import { env, httpAction } from "./_generated/server";
import { authComponent, authOptions, createAuth } from "./auth";

const http = httpRouter();
authComponent.registerRoutesLazy(http, createAuth);

const loopback = /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/u;
if (
  env.BROWSER_TESTS === "1" &&
  loopback.test(env.CONVEX_CLOUD_URL) &&
  loopback.test(env.CONVEX_SITE_URL) &&
  loopback.test(env.SITE_URL ?? "")
) {
  http.route({
    path: "/test/session",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      if (
        request.headers.get("X-Browser-Test") !== "1" ||
        (await request.text())
      ) {
        return new Response(null, { status: 400 });
      }
      const options = authOptions(ctx);
      const auth = betterAuth({
        ...options,
        plugins: [...options.plugins, testUtils()],
      });
      const { test } = await auth.$context;
      const user = await test.saveUser(test.createUser());
      const cookies = await test.getCookies({ userId: user.id });
      return Response.json(cookies, {
        headers: { "Cache-Control": "no-store" },
      });
    }),
  });
}
export default http;
