"use client";

import { destination } from "./config";

const queryOrHash = /[?#]/u;
const ambiguousPath = /%(?:25|2e|2f|5c)|\\|(?:^|\/)\.{1,2}(?:\/|$)/iu;

export function guardedFetch(baseUrl: string): typeof fetch {
  const base = destination("Custom", baseUrl);
  const prefix = base?.pathname.endsWith("/")
    ? base.pathname.slice(0, -1)
    : base?.pathname;
  const blocked = [
    window.location.origin,
    URL.parse(process.env.NEXT_PUBLIC_CONVEX_URL ?? "")?.origin,
    URL.parse(process.env.NEXT_PUBLIC_CONVEX_SITE_URL ?? "")?.origin,
  ];

  return async (input, init) => {
    const raw = input instanceof Request ? input.url : String(input);
    const url = URL.parse(raw);
    if (
      !(base && url) ||
      blocked.includes(url.origin) ||
      url.origin !== base.origin ||
      url.username ||
      url.password ||
      ambiguousPath.test(raw.split(queryOrHash, 1)[0] ?? "") ||
      (url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`))
    ) {
      throw new TypeError("Provider destination refused.");
    }
    try {
      return await fetch(input instanceof Request ? input : url, {
        ...init,
        credentials: "omit",
        redirect: "error",
        referrer: "",
        referrerPolicy: "no-referrer",
      });
    } catch {
      // biome-ignore lint/style/useErrorCause: request errors can contain credentials.
      throw new TypeError("Provider request failed.");
    }
  };
}
