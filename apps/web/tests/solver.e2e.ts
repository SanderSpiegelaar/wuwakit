import { test as it, test } from "@e2e-dev/web";
import { expect } from "e2e";

test.describe("Solver browser check", () => {
  it("checks solver compatibility from the Echo bag", async ({
    agent,
    app,
    screen,
  }) => {
    await app.open("/echoes");
    await screen.getByRole("heading", "Echo bag").waitFor();

    await agent.act("Go to Solver and run the browser check once.");

    await expect(screen.getByRole("status")).toHaveText("2 + 3 = 5");
  });
});
