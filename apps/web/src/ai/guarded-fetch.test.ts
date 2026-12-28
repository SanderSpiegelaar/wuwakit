import { once } from "node:events";
import { createServer } from "node:http";
import { afterEach, expect, test, vi } from "vitest";
import { saveConfig } from "./config";
import { guardedFetch } from "./guarded-fetch";

const base = "https://provider.test/v1";
const app = "https://app.test";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("never sends to the app backend or an insecure remote base", async () => {
  vi.stubGlobal("window", { location: new URL(app) });
  const convex = "https://example.convex.cloud";
  const site = "https://example.convex.site";
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", convex);
  vi.stubEnv("NEXT_PUBLIC_CONVEX_SITE_URL", site);
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  await Promise.all(
    [convex, site, "http://provider.test/v1"].map((url) =>
      expect(guardedFetch(url)(url)).rejects.toThrow("refused")
    )
  );
  expect(send).not.toHaveBeenCalled();
});

test("rejects foreign, ambiguous and out-of-scope paths before sending", async () => {
  vi.stubGlobal("window", { location: new URL(app) });
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  const request = guardedFetch(base);
  await Promise.all(
    [
      "https://other.test/v1",
      "https://provider.test.evil/v1",
      "https://provider.test:8443/v1",
      "https://provider.test/v2",
      `${base}evil/chat`,
      `${base}/../private`,
      `${base}/%2e%2e/private`,
      `${base}/%252e%252e%252fprivate`,
      `${base}/nested%2f..%5cprivate`,
      `${base}%2Fchat`,
    ].map((url) => expect(request(url)).rejects.toThrow("refused"))
  );
  await expect(guardedFetch(app)(app)).rejects.toThrow("refused");
  expect(send).not.toHaveBeenCalled();
});

test("enforces privacy options on Request and URL inputs", async () => {
  vi.stubGlobal("window", { location: new URL(app) });
  const send = vi.fn().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", send);
  await Promise.all(
    [new Request(base), new URL(`${base}/chat?alt=sse`)].map((input) =>
      guardedFetch(base)(input, {
        credentials: "include",
        redirect: "follow",
      })
    )
  );
  for (const n of [1, 2]) {
    expect(send).toHaveBeenNthCalledWith(
      n,
      expect.anything(),
      expect.objectContaining({
        credentials: "omit",
        redirect: "error",
        referrer: "",
        referrerPolicy: "no-referrer",
      })
    );
  }
});

test("refuses a real redirect without contacting its target", async () => {
  vi.stubGlobal("window", { location: new URL(app) });
  const paths: (string | undefined)[] = [];
  const server = createServer((req, res) => {
    paths.push(req.url);
    res.writeHead(307, { location: "/outside" }).end();
  }).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Missing port");
    }
    const url = `http://127.0.0.1:${address.port}/v1`;
    await expect(guardedFetch(url)(url)).rejects.toThrow("failed");
    expect(paths).toEqual(["/v1"]);
  } finally {
    server.close();
  }
});

test("canonical backend hosts are refused on save and send", async () => {
  vi.stubGlobal("window", { location: new URL(app) });
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://api.test");
  vi.stubEnv("NEXT_PUBLIC_CONVEX_SITE_URL", "https://site.test");
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { setItem });
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  await Promise.all(
    [
      "wuwakit.com.",
      "cdn.WuWaKit.com",
      "convex.cloud",
      "a.convex.site.",
      "abc.convex.cloud.",
      "APP.test.:9090",
      "site.test.",
      "api.test:8888",
    ].map(async (host) => {
      const url = new URL(`https://${host}/v1`).href;
      expect
        .soft(
          saveConfig({
            provider: "Custom",
            apiKey: "",
            model: "mock",
            baseUrl: url,
          })
        )
        .toBe(false);
      await expect.soft(guardedFetch(url)(url)).rejects.toThrow("refused");
    })
  );
  expect(setItem).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});
