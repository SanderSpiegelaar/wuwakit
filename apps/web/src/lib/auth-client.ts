import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { Effect } from "effect";
import { useState } from "react";
import { appRoutes } from "@/app/routes";
import { runtime } from "./runtime";

export const authClient = createAuthClient({ plugins: [convexClient()] });

function returnPath(path: string | null) {
  if (!path?.startsWith("/") || path.startsWith("//")) {
    return "/";
  }
  const url = URL.parse(path, location.origin);
  return url?.origin === location.origin ? url.href : "/";
}

export function useAuthAction() {
  const [status, setStatus] = useState<"idle" | "pending" | "failed">("idle");

  function run(action: () => Promise<{ error: unknown }>) {
    setStatus("pending");
    runtime.runFork(
      Effect.tryPromise(action).pipe(
        Effect.match({
          onFailure: () => setStatus("failed"),
          onSuccess: ({ error }) => setStatus(error ? "failed" : "idle"),
        })
      )
    );
  }

  return {
    status,
    signOut: () => run(() => authClient.signOut()),
    signIn: (provider: "discord" | "google", path: string | null) =>
      run(() =>
        authClient.signIn.social({
          provider,
          callbackURL: returnPath(path),
          errorCallbackURL: path
            ? `${appRoutes.signIn}?${new URLSearchParams({ returnTo: path })}`
            : appRoutes.signIn,
        })
      ),
  };
}
