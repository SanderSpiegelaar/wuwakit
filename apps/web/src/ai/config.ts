"use client";

import { Option, Schema } from "effect";

const storageKey = "wuwakit_byok_v1";
export const providers = [
  "OpenRouter",
  "OpenAI",
  "Gemini",
  "Anthropic",
  "Custom",
] as const;
export type Provider = (typeof providers)[number];

const endpoints = {
  OpenRouter: "https://openrouter.ai/api/v1",
  OpenAI: "https://api.openai.com/v1",
  Gemini: "https://generativelanguage.googleapis.com/v1beta",
  Anthropic: "https://api.anthropic.com/v1",
};

const loopback = /^127(?:\.\d{1,3}){3}$/u;

const trailingDots = /\.+$/u;
function canonical(host: string) {
  return host.toLowerCase().replace(trailingDots, "");
}
function backend(hostname: string) {
  const host = canonical(hostname);
  const configured = [
    typeof window === "undefined" ? undefined : window.location.hostname,
    URL.parse(process.env.NEXT_PUBLIC_CONVEX_URL ?? "")?.hostname,
    URL.parse(process.env.NEXT_PUBLIC_CONVEX_SITE_URL ?? "")?.hostname,
  ];
  return (
    !host ||
    configured.some((value) => value && canonical(value) === host) ||
    ["wuwakit.com", "convex.cloud", "convex.site"].some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    )
  );
}

export function destination(provider: Provider, baseUrl: string) {
  const url = URL.parse(provider === "Custom" ? baseUrl : endpoints[provider]);
  if (
    !url ||
    backend(url.hostname) ||
    url.username ||
    url.password ||
    url.href.includes("?") ||
    url.href.includes("#")
  ) {
    return;
  }
  const local =
    url.hostname === "localhost" ||
    url.hostname === "[::1]" ||
    loopback.test(url.hostname);
  if (url.protocol === "https:" || (local && url.protocol === "http:")) {
    return url;
  }
}

const config = Schema.Struct({
  provider: Schema.Literals(providers),
  baseUrl: Schema.String,
  model: Schema.String,
  apiKey: Schema.String,
});
export type ProviderConfig = typeof config.Type;
const decode = Schema.decodeUnknownOption(Schema.fromJsonString(config));

function valid(value: ProviderConfig) {
  return (
    value.model.trim() &&
    (value.provider === "Custom" || value.apiKey.trim()) &&
    destination(value.provider, value.baseUrl)?.href === value.baseUrl
  );
}

export function readConfig() {
  const value = Option.getOrUndefined(decode(localStorage.getItem(storageKey)));
  return value && valid(value) ? value : undefined;
}

export function saveConfig(value: ProviderConfig) {
  if (!valid(value)) {
    return false;
  }
  localStorage.setItem(storageKey, JSON.stringify(value));
  return true;
}

// Another tab can clear the key or change its destination.
export function subscribe(refresh: (source: "storage" | "restore") => void) {
  function changed(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) {
      refresh("storage");
    }
  }
  function shown(event: PageTransitionEvent) {
    if (event.persisted) {
      refresh("restore");
    }
  }
  window.addEventListener("storage", changed);
  window.addEventListener("pageshow", shown);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener("pageshow", shown);
  };
}

export function clearConfig() {
  localStorage.removeItem(storageKey);
}
