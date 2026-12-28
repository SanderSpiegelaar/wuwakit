import { expect, signIn, test } from "./fixtures";

test("a visitor sees a prompt without personal content", async ({ page }) => {
  await page.goto("/devices");
  const main = page.getByRole("main");
  await expect(main.getByText("Sign in to view your account.")).toBeVisible();
  await expect(main.getByText("Desktop pairing", { exact: false })).toHaveCount(
    0
  );
  await main.getByRole("link", { name: "Sign in" }).click();
  await expect(
    page.getByRole("button", { name: "Continue with Discord" })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue with Google" })
  ).toBeVisible();
  await expect(page).toHaveURL("/sign-in?returnTo=%2Fdevices");
});

test("a Better Auth session survives reload and ends on sign-out", async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, baseURL);
  await page.route("**/api/auth/convex/token", (route) =>
    route.fulfill({ json: { token: null } })
  );
  // Accept the Convex socket so sign-out unmounts a live client.
  let sockets = 0;
  await page.routeWebSocket("ws://127.0.0.1:3210/**", () => {
    sockets += 1;
  });
  await page.goto("/devices");
  await expect.poll(() => sockets).toBeGreaterThan(0);
  sockets = 0;
  await page.reload();
  await expect.poll(() => sockets).toBeGreaterThan(0);
  await page.getByRole("link", { name: "Account", exact: true }).click();
  const user = page.getByText("Signed in as Test Rover");
  await expect(user).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("Signed out")).toBeVisible();
  await expect(user).toHaveCount(0);
  await page.goto("/devices");
  await expect(page.getByText("Sign in to view your account.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Sign in to view your account.")).toBeVisible();
});

test("provider errors are clear and external return paths are refused", async ({
  page,
}) => {
  await page.goto("/sign-in?error=access_denied&returnTo=%2F%5Cexample.org");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Sign-in was cancelled."
  );
  await page.route("**/api/auth/sign-in/social", async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      provider: "google",
      callbackURL: "/",
    });
    await route.fulfill({
      json: { redirect: true, url: "/sign-in?error=failed" },
    });
  });
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Sign-in failed"
  );
});

test("Discord returns to the requested same-origin page", async ({
  page,
  baseURL,
}) => {
  await page.goto("/sign-in?returnTo=%2Fdevices");
  await page.route("**/api/auth/sign-in/social", async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      provider: "discord",
      callbackURL: `${baseURL}/devices`,
      errorCallbackURL: "/sign-in?returnTo=%2Fdevices",
    });
    await route.fulfill({ json: { redirect: true, url: "/devices" } });
  });
  await page.getByRole("button", { name: "Continue with Discord" }).click();
  await expect(page).toHaveURL("/devices");
});
