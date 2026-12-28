"use client";

import { Button } from "@workspace/ui/components/button";
import { AnswerPanel, PageGrid } from "@workspace/ui/components/page-grid";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { appRoutes } from "@/app/routes";
import { authClient, useAuthAction } from "@/lib/auth-client";
import { SignInLink } from "../account";

const settings = [
  {
    href: appRoutes.devices,
    title: "Devices",
    description: "View devices and remove access.",
  },
  {
    href: appRoutes.provider,
    title: "AI provider",
    description: "Manage your API key in this browser.",
  },
];

export default function AccountPage() {
  const { data, isPending } = authClient.useSession();

  const { signOut, status } = useAuthAction();
  const identity = data
    ? `Signed in as ${data.user.name || data.user.email}`
    : "Signed out";
  const sessionLabel = isPending ? "Checking session…" : identity;
  return (
    <PageGrid
      answer={
        <AnswerPanel>
          <h1>Account</h1>
          <p className="text-muted-foreground" role="status">
            {sessionLabel}
          </p>
        </AnswerPanel>
      }
    >
      <h2 className="sr-only">Account settings</h2>
      <div className="mb-11 border-t">
        {settings.map(({ href, title, description }) => (
          <Link
            className="group flex items-center gap-5 border-b py-5 min-[701px]:py-[26px]"
            href={href}
            key={href}
          >
            <span>
              <strong className="display-heading group-hover:text-primary mb-1 block text-[1.375rem] leading-[1.2] tracking-[-0.025em] font-stretch-[112%] min-[701px]:text-[1.625rem]">
                {title}
              </strong>
              <span className="text-muted-foreground">{description}</span>
            </span>
            <ArrowRight
              aria-hidden
              className="text-primary ml-auto size-5 shrink-0"
            />
          </Link>
        ))}
      </div>
      {!isPending &&
        (data ? (
          <div className="grid justify-items-start gap-2">
            <Button
              className="px-0 font-medium"
              disabled={status === "pending"}
              onClick={signOut}
              size="sm"
              variant="link"
            >
              Sign out
            </Button>
            {status === "failed" && (
              <p role="alert">Sign-out failed. Try again.</p>
            )}
            <Link
              className="text-muted-foreground hover:text-primary mt-5 flex min-h-11 items-center font-medium underline"
              href={appRoutes.deleteAccount}
            >
              Delete account
            </Link>
          </div>
        ) : (
          <SignInLink />
        ))}
    </PageGrid>
  );
}
