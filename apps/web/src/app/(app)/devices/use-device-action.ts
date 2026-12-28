import { ConvexError } from "convex/values";
import { Effect } from "effect";
import { useState } from "react";
import { runtime } from "@/lib/runtime";

export function useDeviceAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  function run<T>(
    action: () => Promise<T>,
    success: (value: T) => void,
    fallback: string
  ) {
    setPending(true);
    setError("");
    runtime.runFork(
      Effect.tryPromise({
        try: action,
        catch: (cause) => {
          if (cause instanceof ConvexError) {
            if (cause.data === "Inventory changed") {
              return "Your inventory changed during pairing. Start again to review what will be removed.";
            }
            if (cause.data === "Already paired") {
              return "Another desktop was just paired. Check the current device before starting again.";
            }
          }
          return fallback;
        },
      }).pipe(
        Effect.match({
          onFailure: (message) => {
            setPending(false);
            setError(message);
          },
          onSuccess: (value) => {
            setPending(false);
            success(value);
          },
        })
      )
    );
  }
  return { pending, error, run };
}
