import type { BrowserContext } from "@playwright/test";
import { test as base, expect } from "@playwright/test";
import { betterAuth } from "better-auth";
import { testUtils } from "better-auth/plugins";

const hydration = /hydrat|server.rendered HTML|did not match/iu;

export const test = base.extend<{ browserErrors: undefined }>({
  browserErrors: [
    async ({ context }, use) => {
      const errors: string[] = [];
      context.on("console", (message) => {
        if (
          message.type() === "error" ||
          (message.type() === "warning" && hydration.test(message.text()))
        ) {
          errors.push(message.text());
        }
      });
      // Accept Convex without answering. Tests with a backend add their own route.
      await context.routeWebSocket("ws://127.0.0.1:3210/**", () => undefined);
      context.on("weberror", (event) => errors.push(event.error().message));
      await use(undefined);
      expect(errors, "Unexpected browser errors").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect } from "@playwright/test";

export async function signIn(context: BrowserContext, baseURL?: string) {
  // Only Playwright hosts this in-memory Better Auth instance.
  const auth = betterAuth({
    baseURL,
    secret: crypto.randomUUID(),
    plugins: [testUtils()],
  });
  const { test: helpers } = await auth.$context;
  const user = await helpers.saveUser(
    helpers.createUser({ name: "Test Rover" })
  );
  await context.addCookies(await helpers.getCookies({ userId: user.id }));
  await context.route("**/api/auth/**", async (route) => {
    const request = route.request();
    const response = await auth.handler(
      new Request(request.url(), {
        method: request.method(),
        headers: await request.allHeaders(),
        body: request.postData(),
      })
    );
    await route.fulfill({
      status: response.status,
      contentType: "application/json",
      body: await response.text(),
    });
  });
}
