import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";

export async function download(page: Page) {
  await page.getByRole("button", { name: "Prepare export" }).click();
  const ready = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download JSON" }).click();
  return readFile(await (await ready).path(), "utf8");
}
