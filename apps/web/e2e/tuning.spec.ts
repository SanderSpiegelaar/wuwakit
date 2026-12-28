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
  await expect(
    page.getByText("Game data could not load. Check your connection.", {
      exact: true,
    })
  ).toBeVisible();
  await expect(result).toHaveCount(0);

  await page.getByRole("button", { name: "Try again" }).press("Enter");
  await expect(result).toContainText("10%");
});

test("phone results stay put during a calculation and slots unlock in order", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/site/tuning-4.0.json", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto(calculator.path);
  const slider = page.getByRole("slider");
  const fourth = page.getByRole("combobox", { name: "Slot 4" });
  const fifth = page.getByRole("combobox", { name: "Slot 5" });
  const summary = page.locator(".tune-summary");
  await expect(slider).toBeEnabled();
  await expect(fourth).toBeDisabled();
  const top = () =>
    slider.evaluate(
      (node) => node.getBoundingClientRect().top + window.scrollY
    );
  const initial = await top();
  await slider.press("End");
  await expect(summary).toHaveAttribute("aria-busy", "true");
  await expect(summary.getByText("Calculating…")).toBeVisible();
  await expect(summary.getByText("37.8%")).toBeHidden();
  await expect(
    page.getByRole("columnheader", { name: "Calculating…" })
  ).toBeVisible();
  await expect(page.locator(".tune-answer td").first()).toBeHidden();
  expect(await top()).toBe(initial);
  release();
  await expect(summary).toHaveAttribute("aria-busy", "false");
  await expect(fourth).toBeEnabled();
  await expect(fifth).toBeDisabled();
  await fourth.selectOption("hp_flat");
  await expect(fifth).toBeEnabled();
  await expect(summary).toContainText("22.2%");
  const result = page.getByRole("table", { name: "Tuning chances and costs" });
  await expect(result.getByText("Not possible")).toHaveCount(2);
  await slider.press("Home");
  await expect(fourth).toBeEnabled();
  await expect(fifth).toBeDisabled();
  await expect(
    page
      .getByRole("group", { name: "Substats on this Echo" })
      .getByRole("alert")
  ).toContainText("An Echo opens one slot every 5 levels");
  await expect(summary).toHaveCount(0);
  await expect(result).toHaveCount(0);
  await fourth.selectOption("");
  await expect(fourth).toBeDisabled();
  await page.getByLabel("Slot 3", { exact: true }).selectOption("");
  await page.getByLabel("Slot 2", { exact: true }).selectOption("");
  await page.getByLabel("Slot 1", { exact: true }).selectOption("");
  await expect(result).toBeVisible();
});
