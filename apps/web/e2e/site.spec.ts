import type { Page } from "@playwright/test";
import { appRoutes, calculator, origin, pages } from "../src/app/routes";
import { expect, test as it, test } from "./fixtures";

const noindex = /noindex/u;

test.use({ javaScriptEnabled: false });

async function visit(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), path).toBe(200);
  expect(new URL(page.url()).pathname).toBe(path);
}

test("sitemap lists the public pages and their HTML works without JavaScript", async ({
  page,
  request,
}) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  const urls = Array.from(
    (await response.text()).matchAll(/<loc>(?<url>[^<]+)<\/loc>/gu),
    (match) => match.groups?.url ?? ""
  );
  expect(urls).toEqual(pages.map(({ path }) => origin + path));
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  const links = new Set<string>();
  for (const url of urls) {
    const path = new URL(url).pathname;
    // biome-ignore lint/performance/noAwaitInLoops: Reuse the same browser tab for each document.
    await checkDocument(path, url);
  }
  async function checkDocument(path: string, url: string) {
    await visit(page, path);
    await expect(page.locator("h1")).toHaveCount(1);
    const scripts = await page
      .locator('script[type="application/ld+json"]')
      .allTextContents();
    expect(scripts.length, path).toBeGreaterThan(0);
    for (const script of scripts) {
      expect(() => JSON.parse(script), path).not.toThrow();
    }
    const title = (await page.title()).trim();
    const description =
      (
        await page.locator('meta[name="description"]').getAttribute("content")
      )?.trim() ?? "";
    expect(title).toBeTruthy();
    expect(description).toBeTruthy();
    expect(titles.has(title), title).toBe(false);
    expect(descriptions.has(description), description).toBe(false);
    titles.add(title);
    descriptions.add(description);
    const canonical = await page
      .locator('link[rel="canonical"]')
      .getAttribute("href");
    expect(new URL(canonical ?? "").href).toBe(url);
    const targets = await page
      .locator("a[href]")
      .evaluateAll((anchors) =>
        anchors.map((anchor) => anchor.getAttribute("href") ?? "")
      );
    for (const href of targets) {
      const target = new URL(href, url);
      if (target.origin === origin) {
        links.add(target.pathname + target.search + target.hash);
      }
    }
  }
  for (const href of links) {
    // biome-ignore lint/performance/noAwaitInLoops: Limit concurrent requests to the local server.
    await checkLink(href);
  }
  async function checkLink(href: string) {
    const { hash } = new URL(href, origin);
    const result = await request.get(href);
    expect(result.status(), href).toBe(200);
    if (!hash) {
      return;
    }
    expect(await result.text()).toContain(
      `id="${decodeURIComponent(hash.slice(1))}"`
    );
  }
});

for (const path of Object.values(appRoutes)) {
  test(`${path} is noindex without JavaScript`, async ({ page }) => {
    await visit(page, path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      noindex
    );
  });
}

test("missing pages have a descriptive title", async ({ request }) => {
  const response = await request.get("/no-such-page");
  expect(response.status()).toBe(404);
  expect(await response.text()).toContain(
    "<title>Page not found | WuWaKit</title>"
  );
});

for (const javaScriptEnabled of [false, true]) {
  test.describe(`phone menu with JavaScript ${javaScriptEnabled ? "on" : "off"}`, () => {
    it.use({ javaScriptEnabled, viewport: { width: 390, height: 844 } });
    it("closes after following a link", async ({ page }) => {
      await visit(page, calculator.path);
      await expect(page.getByRole("slider")).toBeEnabled({
        enabled: javaScriptEnabled,
      });
      const menu = page.locator("header details");
      await menu.locator("summary").click();
      await menu.getByRole("link", { name: "Guides" }).click();
      await expect(page).toHaveURL("/guides");
      await expect(menu).toHaveJSProperty("open", false);
    });
  });
}
