"use client";

import { Button } from "@workspace/ui/components/button";
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useAuthAction } from "@/lib/auth-client";

function Providers() {
  const params = useSearchParams();
  const { signIn, status } = useAuthAction();
  const error = params.get("error");
  return (
    <div className="mb-8 flex flex-wrap gap-3 min-[701px]:mb-12 max-[701px]:[&>*]:w-full">
      {(error !== null || status === "failed") && (
        <p className="w-full" role="alert">
          {status !== "failed" && error === "access_denied"
            ? "Sign-in was cancelled."
            : "Sign-in failed. Please try again."}
        </p>
      )}
      <Button
        disabled={status === "pending"}
        onClick={() => signIn("discord", params.get("returnTo"))}
        variant="outline"
      >
        Continue with Discord
      </Button>
      <Button
        disabled={status === "pending"}
        onClick={() => signIn("google", params.get("returnTo"))}
        variant="outline"
      >
        Continue with Google
      </Button>
      {status === "pending" && <p role="status">Signing in…</p>}
    </div>
  );
}

export default function SignIn() {
  return (
    <PageGrid
      answer={
        <AnswerPanel>
          <h1>Sign in to sync your gear</h1>
          <p className="text-muted-foreground">
            Sign-in is optional. You can import gear and check builds in this
            browser without an account.
          </p>
        </AnswerPanel>
      }
    >
      <h2 className="sr-only">Sign-in options</h2>
      <Suspense fallback={<p role="status">Loading sign-in options…</p>}>
        <Providers />
      </Suspense>
      <div>
        <DetailRow title="What WuWaKit stores">
          We ask Discord or Google for your basic profile and email address. We
          store your login and the game data you choose to sync. We never see
          your password.
        </DetailRow>
      </div>
    </PageGrid>
  );
}
