"use client";

import { Button, buttonVariants } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import { cn } from "@workspace/ui/lib/utils";
import { useAction } from "convex/react";
import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { appRoutes } from "@/app/routes";
import { authClient, useAuthAction } from "@/lib/auth-client";
import { api } from "../../../../../../convex/_generated/api";
import { PersonalView } from "../account";
import { useDeviceAction } from "../devices/use-device-action";

function BrowserData() {
  return (
    <DetailRow title="What stays">
      Your PC keeps its local data. Copies may remain in database backups. Your
      AI provider settings, including the API key, and an imported account stay
      in this browser. Clear them on the{" "}
      <Link className="underline" href={appRoutes.provider}>
        AI provider
      </Link>{" "}
      and{" "}
      <Link className="underline" href={appRoutes.echoes}>
        Echoes
      </Link>{" "}
      pages, or clear this site&apos;s data in your browser. Discord or Google
      may still list WuWaKit as a connected app until you remove it there.
      WuWaKit clears their tokens when you sign in, and deleting your account
      removes any left from earlier sign-ins.
    </DetailRow>
  );
}

function Confirmation({ onDeleted }: { onDeleted: () => void }) {
  const [confirmation, setConfirmation] = useState("");
  const remove = useAction(api.devices.deleteAccount);
  const { pending, error, run } = useDeviceAction();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending && confirmation === "DELETE") {
          run(
            () => remove({}),
            onDeleted,
            "Deletion was interrupted. Some data may already be gone. Try again to finish."
          );
        }
      }}
    >
      <h2 className="sr-only">Confirm deletion</h2>
      <label className="mb-6 grid gap-2 font-semibold">
        <span>Type DELETE to enable the delete button</span>
        <Input
          autoComplete="off"
          disabled={pending}
          onChange={(event) => setConfirmation(event.target.value)}
          spellCheck={false}
          value={confirmation}
        />
      </label>
      <div className="mb-8 flex flex-wrap gap-3 min-[701px]:mb-12 max-[701px]:[&>*]:w-full">
        <Button
          disabled={pending || confirmation !== "DELETE"}
          type="submit"
          variant="destructive"
        >
          {pending ? "Deleting…" : "Delete account"}
        </Button>
        {!pending && (
          <Link
            className={cn(buttonVariants({ variant: "outline" }))}
            href={appRoutes.account}
          >
            Cancel
          </Link>
        )}
      </div>
      {!!error && <p role="alert">{error}</p>}
      <div>
        <BrowserData />
      </div>
    </form>
  );
}

export default function DeleteAccount() {
  const [deleted, setDeleted] = useState(false);
  const { signOut, status } = useAuthAction();
  const { data } = authClient.useSession();
  return (
    <PageGrid
      answer={
        <AnswerPanel className="wrap-anywhere">
          {!deleted && data && (
            <div className="mb-5 flex items-center gap-4">
              <TriangleAlert aria-hidden className="size-7 shrink-0" />
              Signed in as {data.user.name || data.user.email}
            </div>
          )}
          <h1>{deleted ? "Account deleted" : "Delete your account?"}</h1>
          <p className="text-muted-foreground" role="status">
            {deleted
              ? "Your login and synced data are gone. Your PC still has its local data."
              : "This erases your login, synced gear, materials and Convene history. It signs you out everywhere and disconnects your PC. You cannot undo this."}
          </p>
        </AnswerPanel>
      }
    >
      {deleted ? (
        <>
          <BrowserData />
          {status === "pending" && <p role="status">Signing out…</p>}
          {status === "failed" && (
            <Button className="mt-6" onClick={signOut}>
              Retry sign-out
            </Button>
          )}
        </>
      ) : (
        <PersonalView>
          <Confirmation
            onDeleted={() => {
              setDeleted(true);
              signOut();
            }}
          />
        </PersonalView>
      )}
    </PageGrid>
  );
}
