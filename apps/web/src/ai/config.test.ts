import { expect, test, vi } from "vitest";
import { destination, readConfig } from "./config";

test.each(["localhost", "127.42.0.7", "[::1]", "127.1"])(
  "allows parsed loopback %s",
  (host) => {
    expect(destination("Custom", `http://${host}:8080/v1`)).toBeDefined();
  }
);

test.each([
  "http://localhost.example.com",
  "http://127.0.0.1.example.com",
  "http://128.0.0.1",
  "ftp://localhost",
  "https://user:pass@example.com",
  "https://example.com?",
  "https://example.com#fragment",
])("refuses %s", (url) => {
  expect(destination("Custom", url)).toBeUndefined();
});

test("reject malformed or redirected settings without exposing the stored value", () => {
  const getItem = vi
    .fn()
    .mockReturnValueOnce("{")
    .mockReturnValueOnce(
      JSON.stringify({
        provider: "OpenAI",
        model: "test",
        apiKey: "synthetic",
        baseUrl: "https://example.com/v1",
      })
    );
  vi.stubGlobal("localStorage", { getItem });
  try {
    expect(readConfig()).toBeUndefined();
    expect(readConfig()).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});
