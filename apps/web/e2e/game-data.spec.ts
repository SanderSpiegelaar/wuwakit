import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setup } from "./account-backend";
import { expect, test } from "./fixtures";

const url = "https://assets.example/4.0/bundle.json";

test("the solver worker accepts the active bundle and keeps it offline", async ({
  context,
  baseURL,
  page,
}) => {
  const body = await readFile(
    new URL("../../../tests/golden/bundle/valid.json", import.meta.url)
  );
  const { user } = await setup(context, baseURL);
  await user.run((ctx) =>
    ctx.db.insert("gameVersions", {
      version: "4.0.0-1",
      isActive: true,
      releasedAt: 1,
      gameDataUrl: url,
      gameDataHash: createHash("sha256").update(body).digest("hex"),
    })
  );
  let downloads = 0;
  await page.route(url, (route) => {
    downloads += 1;
    return route.fulfill({
      body,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
    });
  });
  const patch = page.getByText("Game data · Patch 4.0.0-1");
  await page.goto("/builds");
  await expect(patch).toBeVisible();
  const loaded = downloads;
  await page.reload();
  await expect(patch).toBeVisible();
  expect(downloads).toBe(loaded);
});
