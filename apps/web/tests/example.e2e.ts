import { test as it, test } from "@e2e-dev/web";
import { expect } from "e2e";

test.describe("Solver", () => {
  it("opens on the solver page", async ({ app, screen }) => {
    await app.open("/");

    await expect(
      screen.getByRole("heading", "Solver", { level: 1 })
    ).toBeVisible();
  });
});
