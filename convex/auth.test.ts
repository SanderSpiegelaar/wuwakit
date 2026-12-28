import { afterEach, expect, test, vi } from "vitest";
import { components } from "./_generated/api";
import { createAuth, requireUserId } from "./auth";
import { asUser, setup } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

test("rejects an anonymous call", async () => {
  await expect(setup().run(requireUserId)).rejects.toThrow("Unauthenticated");
});

test("each session resolves its own subject", async () => {
  const t = setup();
  const alice = await asUser(t, "alice");
  const bob = await asUser(t, "bob");
  const subject = await alice.run(
    async (ctx) => (await ctx.auth.getUserIdentity())?.subject
  );
  expect(await alice.run(requireUserId)).toBe(subject);
  expect(await bob.run(requireUserId)).not.toBe(subject);
});

test("rejects the same identity once the stored session expires", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const user = await asUser(setup(), "alice");
  await user.run(requireUserId);
  vi.advanceTimersByTime(60_001);
  await expect(user.run(requireUserId)).rejects.toThrow("Unauthenticated");
});

test("deleting a session invalidates the next call with the same identity", async () => {
  const user = await asUser(setup(), "alice");
  const userId = await user.run(requireUserId);
  await user.run(async (ctx) => {
    await ctx.runMutation(components.betterAuth.adapter.deleteOne, {
      input: { model: "session", where: [{ field: "userId", value: userId }] },
    });
  });
  await expect(user.run(requireUserId)).rejects.toThrow("Unauthenticated");
});

function localEnv() {
  vi.stubEnv("SITE_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_SECRET", crypto.randomUUID());
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("CONVEX_SITE_URL", "http://127.0.0.1:3211");
  vi.stubEnv("BROWSER_TESTS", "1");
}

test("only complete providers are enabled and test utilities stay out of auth", async () => {
  localEnv();
  vi.stubEnv("DISCORD_CLIENT_ID", "id");
  vi.stubEnv("DISCORD_CLIENT_SECRET", undefined);
  vi.stubEnv("GOOGLE_CLIENT_ID", "id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
  await setup().run(async (ctx) => {
    const auth = createAuth(ctx);
    expect(Object.keys(auth.options.socialProviders)).toEqual(["google"]);
    expect(auth.options.trustedOrigins).toEqual(["http://localhost:3000"]);
    expect(await auth.$context).not.toHaveProperty("test");
  });
});

test("provider tokens are discarded on first and later sign-ins", async () => {
  localEnv();
  await setup().run(async (ctx) => {
    const { internalAdapter } = await createAuth(ctx).$context;
    const tokens = {
      accessToken: "access",
      refreshToken: "refresh",
      idToken: "id",
      accessTokenExpiresAt: new Date(),
      refreshTokenExpiresAt: new Date(),
    };
    const cleared = Object.fromEntries(
      Object.keys(tokens).map((key) => [key, null])
    );
    const created = await internalAdapter.createAccount({
      ...tokens,
      userId: "user",
      providerId: "discord",
      accountId: "alice",
    });
    const stored = () =>
      ctx.runQuery(components.betterAuth.adapter.findOne, {
        model: "account",
        where: [{ field: "accountId", value: "alice" }],
      });
    expect(await stored()).toMatchObject({ providerId: "discord", ...cleared });
    // A row saved before tokens were discarded.
    await ctx.runMutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: "account",
        where: [{ field: "_id", value: created.id }],
        update: { accessToken: "old", refreshToken: "old", idToken: "old" },
      },
    });
    await internalAdapter.updateAccount(created.id, tokens);
    expect(await stored()).toMatchObject({ providerId: "discord", ...cleared });
  });
});

test("wildcards cannot be trusted origins", async () => {
  localEnv();
  vi.stubEnv("SITE_URL", "https://*.example.com");
  await expect(
    setup().run(async (ctx) => createAuth(ctx).options.baseURL)
  ).rejects.toThrow("Invalid authentication configuration");
});

test.each([
  ["CONVEX_CLOUD_URL", "https://prod.convex.cloud"],
  ["CONVEX_SITE_URL", "https://prod.convex.site"],
  ["SITE_URL", "https://wuwakit.com"],
  ["BROWSER_TESTS", undefined],
])("browser test route is absent with %s=%s", async (key, value) => {
  localEnv();
  vi.stubEnv(key, value);
  vi.resetModules();
  const { default: http } = await import("./http");
  expect(http.lookup("/test/session", "POST")).toBeNull();
});

test("local browser cookies authenticate a fresh session", async () => {
  localEnv();
  vi.resetModules();
  const t = setup();
  const response = await t.fetch("/test/session", {
    method: "POST",
    headers: { "X-Browser-Test": "1" },
  });
  expect(response.status).toBe(200);
  const [cookie] = await response.json();
  const session = await t.fetch("/api/auth/get-session", {
    headers: { cookie: `${cookie.name}=${cookie.value}` },
  });
  expect((await session.json())?.user?.id).toBeTruthy();
});
