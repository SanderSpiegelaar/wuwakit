"use client";

import { Button } from "@workspace/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog";
import { Input } from "@workspace/ui/components/input";
import { useAction, useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../../../convex/_generated/api";
import { PersonalView } from "../account";
import { useDeviceAction } from "./use-device-action";

function focusTitle(title: HTMLElement | null) {
  title?.focus();
}

function Token({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  const { pending, error, run } = useDeviceAction();
  return (
    <>
      <DialogTitle ref={focusTitle} tabIndex={-1}>
        Copy your sync token
      </DialogTitle>
      <DialogDescription>
        Paste this token into the WuWaKit desktop app. You can’t see it again
        after closing this dialog.
      </DialogDescription>
      <code className="bg-muted rounded-lg p-3 break-all select-all">
        {token}
      </code>
      <Button
        disabled={pending}
        onClick={() =>
          run(
            () => navigator.clipboard.writeText(token),
            () => setCopied(true),
            "Copy failed. Select the token and copy it manually."
          )
        }
      >
        Copy token
      </Button>
      <p role="status">{error || (copied && "Token copied.")}</p>
      <DialogClose render={<Button variant="outline" />}>Done</DialogClose>
    </>
  );
}

function Pair({
  hasData,
  paired,
  onBusy,
}: {
  hasData: boolean;
  paired: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const pair = useAction(api.devices.pair);
  const { pending, error, run } = useDeviceAction();
  const [name, setName] = useState("");
  const [step, setStep] = useState<"name" | "replace" | "account">("name");
  const [token, setToken] = useState<string>();
  function create(sameGameAccount?: boolean) {
    run(
      async () => {
        onBusy(true);
        try {
          return await pair({ deviceName: name.trim(), sameGameAccount });
        } finally {
          onBusy(false);
        }
      },
      (result) => {
        if (result === null) {
          setStep("replace");
        } else {
          setToken(result);
        }
      },
      "Check the current device and start again. Some stored data may already have been removed."
    );
  }
  if (token) {
    return <Token token={token} />;
  }
  if (error) {
    return (
      <>
        <DialogTitle ref={focusTitle} tabIndex={-1}>
          Pairing stopped
        </DialogTitle>
        <DialogDescription role="alert">{error}</DialogDescription>
        <DialogClose render={<Button />}>Back to devices</DialogClose>
      </>
    );
  }
  return (
    <>
      {step === "name" && (
        <>
          <DialogTitle>Pair a desktop</DialogTitle>
          <DialogDescription>
            {paired
              ? "Creating a token revokes the current desktop’s token. Its local data stays usable."
              : "Choose a name so you can recognize this desktop."}
          </DialogDescription>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (pending || !name.trim()) {
                return;
              }
              if (hasData) {
                setStep("replace");
              } else {
                create();
              }
            }}
          >
            <label className="grid gap-2">
              Device name
              <Input
                autoComplete="off"
                disabled={pending}
                onChange={(event) => setName(event.target.value)}
                required
                value={name}
              />
            </label>
            <Button disabled={pending || !name.trim()} type="submit">
              {hasData ? "Continue" : "Create token"}
            </Button>
          </form>
        </>
      )}
      {step === "replace" && (
        <>
          <DialogTitle ref={focusTitle} tabIndex={-1}>
            Replace your stored inventory?
          </DialogTitle>
          <DialogDescription>
            Pairing {name} revokes the old token and removes all stored Echoes,
            weapons and Resonators from your online account. Choosing No keeps
            everything and creates no token.
          </DialogDescription>
          <DialogClose render={<Button variant="outline" />}>
            No, keep inventory
          </DialogClose>
          <Button onClick={() => setStep("account")}>Yes, continue</Button>
        </>
      )}
      {step === "account" && (
        <>
          <DialogTitle ref={focusTitle} tabIndex={-1}>
            Is this the same game account?
          </DialogTitle>
          <DialogDescription>
            Both choices revoke the old token and remove stored Echoes, weapons
            and Resonators. Yes keeps pull history and material balances. No
            removes them too.
          </DialogDescription>
          <Button disabled={pending} onClick={() => create(true)}>
            Yes, same account
          </Button>
          <Button
            disabled={pending}
            onClick={() => create(false)}
            variant="destructive"
          >
            No, different account
          </Button>
        </>
      )}
      {!!pending && <p role="status">Creating token…</p>}
    </>
  );
}

function DevicePanel() {
  const state = useQuery(api.devices.pairingState);
  const revoke = useMutation(api.devices.revoke);
  const { pending, error, run } = useDeviceAction();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!state) {
    return <p role="status">Loading devices…</p>;
  }
  const { device, hasData } = state;
  return (
    <section className="bg-card mt-5 grid max-w-md gap-4 rounded-xl border p-5">
      {device ? (
        <>
          <h2 className="font-medium break-all">{device.deviceName}</h2>
          <p className="text-muted-foreground text-sm">
            Last use:{" "}
            {device.lastUsedAt === undefined
              ? "Never used"
              : new Date(device.lastUsedAt).toLocaleString()}
          </p>
          <Dialog key={device.deviceId}>
            <DialogTrigger render={<Button variant="outline" />}>
              Revoke access
            </DialogTrigger>
            <DialogContent className="max-h-[90dvh] overflow-y-auto wrap-anywhere">
              <DialogTitle>Revoke access for {device.deviceName}?</DialogTitle>
              <DialogDescription>
                This desktop will stop syncing. Its local data stays usable.
              </DialogDescription>
              <DialogClose render={<Button variant="outline" />}>
                Cancel
              </DialogClose>
              <Button
                disabled={pending}
                onClick={() =>
                  run(
                    () => revoke({ deviceId: device.deviceId }),
                    () => undefined,
                    "Couldn’t revoke access. Try again."
                  )
                }
                variant="destructive"
              >
                Confirm revocation
              </Button>
              {!!error && <p role="alert">{error}</p>}
            </DialogContent>
          </Dialog>
        </>
      ) : (
        <p>No desktop paired.</p>
      )}
      {/* Closing while the token is created would lose the only copy. */}
      <Dialog onOpenChange={(next) => busy || setOpen(next)} open={open}>
        <DialogTrigger render={<Button />}>
          {device ? "Replace desktop" : "Pair a desktop"}
        </DialogTrigger>
        {!!open && (
          <DialogContent className="max-h-[90dvh] overflow-y-auto wrap-anywhere">
            <Pair hasData={hasData} onBusy={setBusy} paired={!!device} />
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}

export default function Devices() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Devices</h1>
      <PersonalView>
        <DevicePanel />
      </PersonalView>
    </>
  );
}
