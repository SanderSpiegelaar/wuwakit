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

export function streamProvider(
  model: Exclude<LanguageModel, string>,
  prompt: string,
  onText: (delta: string) => void,
  signal: AbortSignal
) {
  return Effect.suspend(() => {
    let started = false;
    return Effect.tryPromise({
      try: async (cancel) => {
        const { fullStream } = streamText({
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
          prompt,
          abortSignal: AbortSignal.any([signal, cancel]),
          maxRetries: 0,
          // SDK defaults log raw provider errors and warnings.
          onError: () => undefined,
          onWarning: () => undefined,
        });
        for await (const part of fullStream) {
          signal.throwIfAborted();
          switch (part.type) {
            case "error":
              return Effect.fail(failure(part.error, started));
            case "text-delta":
              onText(part.text);
              break;
            case "finish":
              if (part.finishReason === "stop") {
                return Effect.void;
              }
              break;
            default:
              break;
          }
        }
        throw new Error("Stream incomplete.");
      },
      catch: (error) =>
        signal.aborted ? "Cancelled." : failure(error, started),
    }).pipe(Effect.flatten);
  });
}
