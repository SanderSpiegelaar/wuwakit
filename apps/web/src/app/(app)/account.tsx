"use client";

import { ConvexBetterAuthProvider } from "@convex-dev/better-auth/react";
import { buttonVariants } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { Authenticated, ConvexReactClient } from "convex/react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { Suspense, useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { signInHref } from "@/lib/sign-in-link";

function SignInLinkButton({ href, quiet }: { href: string; quiet?: boolean }) {
  return (
    <Link
      className={
        quiet
          ? "text-muted-foreground hover:text-foreground ml-auto flex min-h-11 items-center font-medium underline"
          : cn(buttonVariants({ variant: "outline" }))
      }
      href={href}
    >
      Sign in
    </Link>
  );
}

function SignInLinkTarget({ path, quiet }: { path: string; quiet?: boolean }) {
  const search = useSearchParams().toString();
  return <SignInLinkButton href={signInHref(path, search)} quiet={quiet} />;
}

export function SignInLink({ quiet }: { quiet?: boolean }) {
  const path = usePathname();
  return (
    <Suspense
      fallback={<SignInLinkButton href={signInHref(path)} quiet={quiet} />}
    >
      <SignInLinkTarget path={path} quiet={quiet} />
    </Suspense>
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
