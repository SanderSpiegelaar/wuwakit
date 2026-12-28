import { once } from "node:events";
import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import type { Provider } from "../src/ai/config";
import { providers } from "../src/ai/config";
import { watchKey } from "./support/key-leak";

const blockedMessage = /may block requests from this origin/u;
const key = "synthetic+only/23=";

function stream(provider: Provider) {
  switch (provider) {
    case "Anthropic":
      return [
        {
          type: "message_start",
          message: {
            id: "m",
            type: "message",
            role: "assistant",
            content: [],
            model: "test-model",
            usage: { input_tokens: 1, output_tokens: 0 },
          },
        },
        {
          type: "content_block_start",
          index: 0,
          content_block: { type: "text", text: "" },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "hello" },
        },
        { type: "content_block_stop", index: 0 },
        {
          type: "message_delta",
          delta: { stop_reason: "end_turn", stop_sequence: null },
          usage: { output_tokens: 1 },
        },
        { type: "message_stop" },
      ]
        .map(
          (event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
        )
        .join("");
    case "Gemini":
      return 'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"hello"}]},"finishReason":"STOP"}]}\n\n';
    default:
      return 'data: {"id":"m","object":"chat.completion.chunk","created":1,"model":"test-model","choices":[{"index":0,"delta":{"role":"assistant","content":"hello"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
  }
}

for (const provider of [...providers, "Blocked"] as const) {
  test(`${provider} streams only to the configured origin`, async ({
    page,
    context,
    baseURL,
  }) => {
    const requests: string[] = [];
    let authorized = false;
    const server = createServer((req, res) => {
      requests.push(req.method ?? "");
      if (provider === "Blocked") {
        res.writeHead(204).end();
        return;
      }
      res.setHeader("Access-Control-Allow-Origin", baseURL ?? "");
      if (req.method === "OPTIONS") {
        res.setHeader("Access-Control-Allow-Methods", "POST");
        res.setHeader(
          "Access-Control-Allow-Headers",
          req.headers["access-control-request-headers"] ?? ""
        );
        res.writeHead(204).end();
        return;
      }
      const { headers } = req;
      const auth = {
        Anthropic:
          headers["x-api-key"] === key &&
          headers["anthropic-dangerous-direct-browser-access"] === "true",
        Gemini: headers["x-goog-api-key"] === key,
        OpenAI: headers.authorization === `Bearer ${key}`,
        OpenRouter: headers.authorization === `Bearer ${key}`,
        Custom: headers.authorization === `Bearer ${key}`,
      };
      authorized =
        !(headers.cookie || headers.referer) &&
        headers.origin === baseURL &&
        auth[provider];
      res
        .writeHead(200, { "Content-Type": "text/event-stream" })
        .end(stream(provider));
    }).listen(0, "127.0.0.2");
    try {
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Missing port");
      }
      const base = new URL(`http://127.0.0.2:${address.port}/v1`);
      const assertPrivate = await watchKey(page, key, [base]);
      await context.routeWebSocket("ws://127.0.0.1:3210/**", () => undefined);
      await page.goto("/provider");
      await page
        .getByRole("combobox", { name: "Provider" })
        .selectOption("Custom");
      await page.getByLabel("Base URL").fill(base.href);
      await page
        .getByLabel("Model")
        .fill(provider === "Blocked" ? "Custom" : provider);
      await page.getByLabel("API key").fill(key);
      await page.getByRole("button", { name: "Save settings" }).click();
      await page.getByRole("button", { name: "Open mock planner" }).click();
      await expect(page.locator("fieldset").getByRole("status")).toHaveText(
        provider === "Blocked" ? blockedMessage : "hello",
        { timeout: 15_000 }
      );
      await assertPrivate();
      expect(requests).toEqual(
        provider === "Blocked" ? ["OPTIONS"] : ["OPTIONS", "POST"]
      );
      expect(authorized).toBe(provider !== "Blocked");
    } finally {
      server.close();
    }
  });
}
