"use client";

import { ConvexBetterAuthProvider } from "@convex-dev/better-auth/react";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import { Authenticated, ConvexReactClient } from "convex/react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { Suspense, useEffect, useState } from "react";
import { authClient, useAuthAction } from "@/lib/auth-client";
import { signInHref } from "@/lib/sign-in-link";

function SignInLinkButton({ href }: { href: string }) {
  return (
    <Link className={buttonVariants({ variant: "outline" })} href={href}>
      Sign in
    </Link>
  );
}

function SignInLinkTarget({ path }: { path: string }) {
  const search = useSearchParams().toString();
  return <SignInLinkButton href={signInHref(path, search)} />;
}

export function SignInLink() {
  const path = usePathname();
  return (
    <Suspense fallback={<SignInLinkButton href={signInHref(path)} />}>
      <SignInLinkTarget path={path} />
    </Suspense>
  );
}

export function UserMenu() {
  const { data } = authClient.useSession();
  const { signOut, status } = useAuthAction();
  return (
    <div className="sm:ml-auto">
      {data ? (
        <details className="relative">
          <summary className="max-w-44 cursor-pointer truncate py-2 text-sm">
            {data.user.name || data.user.email}
          </summary>
          <div className="bg-card absolute z-10 rounded-lg border p-2 shadow-lg sm:right-0">
            <Link
              className={buttonVariants({ variant: "ghost" })}
              href="/delete-account"
              onClick={(event) =>
                event.currentTarget.closest("details")?.removeAttribute("open")
              }
            >
              Delete account
            </Link>
            <Button disabled={status === "pending"} onClick={signOut}>
              Sign out
            </Button>
            {status === "failed" && (
              <p role="alert">Sign-out failed. Try again.</p>
            )}
          </div>
        </details>
      ) : (
        <SignInLink />
      )}
    </div>
  );
}

function PrivateClient({ children }: { children: ReactNode }) {
  const [client, setClient] = useState<ConvexReactClient>();
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  useEffect(() => {
    if (!url) {
      return;
    }
    const convex = new ConvexReactClient(url);
    setClient(convex);
    return () => {
      // The auth provider below clears its token on this client as it unmounts,
      // and React runs this cleanup first.
      queueMicrotask(() => void convex.close());
    };
  }, [url]);
  if (!url) {
    return <p>Account sync is unavailable.</p>;
  }
  return (
    client && (
      <ConvexBetterAuthProvider authClient={authClient} client={client}>
        <Authenticated>{children}</Authenticated>
      </ConvexBetterAuthProvider>
    )
  );
}

export function PersonalView({ children }: { children: ReactNode }) {
  const { data, isPending } = authClient.useSession();
  if (isPending) {
    return <p role="status">Checking session…</p>;
  }
  if (!data) {
    return (
      <div className="mt-5 space-y-3">
        <p>Sign in to view your account.</p>
        <SignInLink />
      </div>
    );
  }
  return (
    <PrivateClient key={JSON.stringify([data.user.id, data.session.id])}>
      {children}
    </PrivateClient>
  );
}
