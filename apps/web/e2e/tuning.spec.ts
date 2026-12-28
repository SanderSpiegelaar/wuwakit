import { calculator } from "../src/app/routes";
import { expect, test } from "./fixtures";

test("tuning loads on keyboard use, reports refusals and recovers from missing data", async ({
  page,
}) => {
  let loads = 0;

  await page.route("**/site/tuning-4.0.json", (route) => {
    loads += 1;
    return route.continue();
  });
  await page.goto(calculator.path);
  const result = page.getByRole("table", { name: "Tuning chances and costs" });
  await expect(result).toContainText("37.8%");
  expect(loads).toBe(0);
  const crit = page.getByRole("button", { name: "Crit. DMG", exact: true });
  await expect(crit).toBeEnabled();
  await crit.press("Space");
  await expect(result).toContainText("10%");
  await expect(result).toContainText("5,950");
  await page
    .getByRole("button", { name: "Crit. Rate", exact: true })
    .press("Space");
  await expect(
    page.getByRole("group", { name: "Substats you want" }).getByRole("alert")
  ).toHaveText("Choose at least one substat you want.");
  expect(loads).toBe(1);
  await page.route(
    "**/site/tuning-4.0.json",
    (route) => route.fulfill({ status: 200, body: "unavailable" }),
    { times: 1 }
  );
  await page.reload();
  await expect(crit).toBeEnabled();
  await crit.press("Space");
  await expect(page.getByText("Game data could not load")).toBeVisible();

  await page.getByRole("button", { name: "Try again" }).press("Enter");
  await expect(result).toContainText("10%");
});
