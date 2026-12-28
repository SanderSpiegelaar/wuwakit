import { expect, test, vi } from "vitest";
import { destination, readConfig, subscribe } from "./config";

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

test("subscribe distinguishes storage changes from page restoration", () => {
  const listeners = new Map<string, (event: unknown) => void>();
  vi.stubGlobal("window", {
    addEventListener(type: string, listener: (event: unknown) => void) {
      listeners.set(type, listener);
    },
    removeEventListener(type: string) {
      listeners.delete(type);
    },
  });
  try {
    const refresh = vi.fn<(source: "storage" | "restore") => void>();
    const unsubscribe = subscribe(refresh);
    listeners.get("storage")?.({ key: "wuwakit_byok_v1" });
    expect(refresh).toHaveBeenLastCalledWith("storage");
    listeners.get("pageshow")?.({ persisted: true });
    expect(refresh).toHaveBeenLastCalledWith("restore");
    unsubscribe();
    expect(listeners.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
