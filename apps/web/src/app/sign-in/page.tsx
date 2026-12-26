"use client";

import { Button } from "@workspace/ui/components/button";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useAuthAction } from "@/lib/auth-client";

function Providers() {
  const params = useSearchParams();
  const { signIn, status } = useAuthAction();
  const error = params.get("error");
  return (
    <div className="mt-5 flex max-w-sm flex-col gap-3">
      {(error !== null || status === "failed") && (
        <p role="alert">
          {status !== "failed" && error === "access_denied"
            ? "Sign-in was cancelled."
            : "Sign-in failed. Please try again."}
        </p>
      )}
      <Button
        disabled={status === "pending"}
        onClick={() => signIn("discord", params.get("returnTo"))}
      >
        Continue with Discord
      </Button>
      <Button
        disabled={status === "pending"}
        onClick={() => signIn("google", params.get("returnTo"))}
      >
        Continue with Google
      </Button>
    </div>
  );
}

export default function SignIn() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
      <Suspense>
        <Providers />
      </Suspense>
    </>
  );
}
