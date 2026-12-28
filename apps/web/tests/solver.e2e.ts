import { test as it, test } from "@e2e-dev/web";
import { expect } from "e2e";

test.describe("Solver navigation", () => {
  it("opens Compare builds from the solver page", async ({
    agent,
    app,
    screen,
  }) => {
    await app.open("/");
    await screen.getByRole("heading", "Solver", { level: 1 }).waitFor();

    await agent.act("Open Compare builds.");

    await expect(
      screen.getByRole("heading", "Compare builds", { level: 1 })
    ).toBeVisible();
  });
});
