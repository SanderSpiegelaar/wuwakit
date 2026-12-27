"use client";

import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";
import { APICallError, streamText, wrapLanguageModel } from "ai";
import { Effect } from "effect";
import type { ProviderConfig } from "./config";
import { guardedFetch } from "./guarded-fetch";

export function providerModel({
  provider,
  baseUrl,
  apiKey,
  model,
}: ProviderConfig) {
  const options = { baseURL: baseUrl, apiKey, fetch: guardedFetch(baseUrl) };
  switch (provider) {
    case "OpenRouter":
      return createOpenRouter(options).chat(model);
    case "OpenAI":
      return createOpenAI(options).chat(model);
    case "Gemini":
      return createGoogleGenerativeAI(options)(model);
    case "Anthropic":
      return createAnthropic({
        ...options,
        headers: { "anthropic-dangerous-direct-browser-access": "true" },
      })(model);
    case "Custom":
      return createOpenAICompatible({ ...options, name: "custom" })(model);
    default:
      throw new Error("Unknown provider.");
  }
}

const interrupted = "The answer was interrupted. Try again.";

function failure(error: unknown, started: boolean) {
  if (APICallError.isInstance(error)) {
    switch (error.statusCode) {
      case 401:
      case 403:
        return "The provider rejected the API key.";
      case 429:
        return "Provider rate limit reached. Try again later.";
      case 200:
        // Adapters report a broken response body with its original status.
        return interrupted;
      case undefined:
        break;
      default:
        return "The provider rejected the request.";
    }
  }
  return started
    ? interrupted
    : "Could not connect. The provider may block requests from this origin. Local calculations are still available.";
}

type RequestOptions = Pick<
  Parameters<typeof streamText>[0],
  "model" | "abortSignal" | "maxRetries" | "onError" | "onWarning"
>;

export function providerRequest(
  model: Exclude<LanguageModel, string>,
  signal: AbortSignal,
  run: (options: RequestOptions) => Promise<void>
) {
  return Effect.suspend(() => {
    let started = false;
    let providerError: unknown;
    return Effect.tryPromise({
      try: async (cancel) => {
        await run({
          model: wrapLanguageModel({
            model,
            middleware: {
              specificationVersion: "v4",
              wrapStream: async ({ doStream }) => {
                const result = await doStream();
                started = true;
                return result;
              },
            },
          }),
          abortSignal: AbortSignal.any([signal, cancel]),
          maxRetries: 0,
          // SDK defaults log raw provider errors and warnings.
          onError: ({ error }) => {
            providerError = error;
          },
          onWarning: () => undefined,
        });
        signal.throwIfAborted();
        if (providerError !== undefined) {
          throw providerError;
        }
      },
      catch: (error) =>
        signal.aborted
          ? "Cancelled."
          : failure(providerError ?? error, started),
    });
  });
}

export function streamProvider(
  model: Exclude<LanguageModel, string>,
  prompt: string,
  onText: (delta: string) => void,
  signal: AbortSignal
) {
  return providerRequest(model, signal, async (options) => {
    const { fullStream } = streamText({ ...options, prompt });
    for await (const part of fullStream) {
      signal.throwIfAborted();
      switch (part.type) {
        case "error":
          throw part.error;
        case "text-delta":
          onText(part.text);
          break;
        case "finish":
          if (part.finishReason === "stop") {
            return;
          }
          break;
        default:
          break;
      }
    }
    throw new Error("Stream incomplete.");
  });
}
