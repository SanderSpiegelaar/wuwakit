"use client";

import { Button, buttonVariants } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { useAction } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { useAuthAction } from "@/lib/auth-client";
import { api } from "../../../../../convex/_generated/api";
import { PersonalView } from "../account";
import { useDeviceAction } from "../devices/use-device-action";

function BrowserData() {
  return (
    <p>
      Your AI provider settings, including the API key, and an imported account
      stay in this browser. Clear them on the{" "}
      <Link className="underline" href="/provider">
        AI provider
      </Link>{" "}
      and{" "}
      <Link className="underline" href="/echoes">
        Echo bag
      </Link>{" "}
      pages, or clear this site&apos;s data in your browser. Discord or Google
      may still list WuWaKit as a connected app until you remove it there.
      WuWaKit clears their tokens when you sign in, and deleting your account
      removes any left from earlier sign-ins.
    </p>
  );
}

function Confirmation({ onDeleted }: { onDeleted: () => void }) {
  const [confirmation, setConfirmation] = useState("");
  const remove = useAction(api.devices.deleteAccount);
  const { pending, error, run } = useDeviceAction();
  return (
    <form
      className="mt-5 max-w-lg space-y-4"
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
      <p>
        This permanently deletes your WuWaKit login, signs you out on all
        devices and disconnects your desktop. Your synced inventory, materials
        and Convene history will be erased.
      </p>
      <p>
        Your desktop keeps its local data. Copies in Convex backups expire on
        their usual schedule.
      </p>
      <BrowserData />
      <label className="block space-y-2">
        <span>Type DELETE to confirm</span>
        <Input
          autoComplete="off"
          disabled={pending}
          onChange={(event) => setConfirmation(event.target.value)}
          value={confirmation}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={pending || confirmation !== "DELETE"}
          type="submit"
          variant="destructive"
        >
          {pending ? "Deleting…" : "Delete account"}
        </Button>
        {!pending && (
          <Link
            className={buttonVariants({ variant: "outline" })}
            href="/devices"
          >
            Cancel
          </Link>
        )}
      </div>
      {!!error && <p role="alert">{error}</p>}
    </form>
  );
}

export default function DeleteAccount() {
  const [deleted, setDeleted] = useState(false);
  const { signOut, status } = useAuthAction();
  if (deleted) {
    return (
      <div className="space-y-3" role="status">
        <h1 className="text-2xl font-semibold tracking-tight">
          Account deleted
        </h1>
        <p>
          Your login and synced data are gone. Your desktop still has its local
          data.
        </p>
        <BrowserData />
        {status === "failed" && (
          <Button onClick={signOut}>Retry sign-out</Button>
        )}
      </div>
    );
  }
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Delete account</h1>
      <PersonalView>
        <Confirmation
          onDeleted={() => {
            setDeleted(true);
            signOut();
          }}
        />
      </PersonalView>
    </>
  );
}
