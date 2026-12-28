import type { Page } from "@playwright/test";

export async function watchKey(page: Page, key: string, allowed: URL[]) {
  const base64 = Buffer.from(key).toString("base64");
  const forms = [
    key,
    encodeURIComponent(key),
    base64,
    encodeURIComponent(base64),
    Buffer.from(key).toString("base64url"),
  ];
  const leaks = new Set<string>();
  function check(channel: string, value: string) {
    if (forms.some((form) => value.includes(form))) {
      leaks.add(channel);
    }
  }

  const headers: Promise<void>[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    check("request URL", url.href);
    if (
      allowed.some(
        (base) =>
          url.origin === base.origin &&
          (url.pathname === base.pathname ||
            url.pathname.startsWith(
              base.pathname.endsWith("/") ? base.pathname : `${base.pathname}/`
            ))
      )
    ) {
      return;
    }
    check("request body", request.postDataBuffer()?.toString() ?? "");
    headers.push(
      request.allHeaders().then(
        (values) => check("request headers", JSON.stringify(values)),
        () => {
          leaks.add("unreadable request headers");
        }
      )
    );
  });
  page.on("console", (message) => check("console", message.text()));
  page.on("pageerror", (error) => check("page error", error.message));
  page.on("framenavigated", (frame) => check("page URL", frame.url()));
  page.on("websocket", (socket) => {
    check("WebSocket URL", socket.url());
    socket.on("framesent", (frame) =>
      check("WebSocket frame", frame.payload.toString())
    );
    socket.on("framereceived", (frame) =>
      check("WebSocket frame", frame.payload.toString())
    );
  });

  // Playwright's routed Convex sockets bypass the browser's network events.
  const binding = `inspectSocketFrame${crypto.randomUUID()}`;
  await page.exposeFunction(binding, (payload: string) =>
    check("WebSocket frame", payload)
  );
  await page.addInitScript((name) => {
    const { send } = WebSocket.prototype;
    WebSocket.prototype.send = function (data) {
      const inspect = Reflect.get(window, name);
      if (typeof data === "string") {
        inspect(data);
      } else {
        new Response(data).text().then(inspect);
      }
      send.call(this, data);
    };
  }, binding);

  return async (extra: Record<string, string> = {}) => {
    for (const [channel, value] of Object.entries(extra)) {
      check(channel, value);
    }
    check("page URL", page.url());
    check(
      "sessionStorage",
      await page.evaluate(() => JSON.stringify(sessionStorage))
    );
    const state = await page.context().storageState({ indexedDB: true });
    check("cookies", JSON.stringify(state.cookies));
    check(
      "IndexedDB",
      JSON.stringify(state.origins.map(({ localStorage: _, ...data }) => data))
    );
    await Promise.all(headers);
    if (leaks.size) {
      throw new Error(`Key detected in ${[...leaks].join(", ")}`);
    }
  };
}
