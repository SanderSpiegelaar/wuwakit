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
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import { useAction, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { appRoutes } from "@/app/routes";
import { authClient } from "@/lib/auth-client";
import { api } from "../../../../../../convex/_generated/api";
import { PersonalView } from "../account";
import { useDeviceAction } from "./use-device-action";

function focusTitle(title: HTMLElement | null) {
  title?.focus();
}

const pairingEnabled = process.env.NEXT_PUBLIC_DESKTOP_PAIRING === "1";

const preview = (
  <span className="text-muted-foreground mb-4 text-[0.9375rem] font-[550]">
    Preview
  </span>
);

interface SyncToken {
  name: string;
  token: string;
}

function Token({ name, token, onDone }: SyncToken & { onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const { pending, error, run } = useDeviceAction();
  return (
    <PageGrid
      answer={
        <AnswerPanel>
          {preview}
          <h1 ref={focusTitle} tabIndex={-1}>
            Copy your sync token
          </h1>
          <p className="text-muted-foreground wrap-anywhere">
            Paste it into the WuWaKit Windows app on {name}. Once you leave this
            page, you can’t see this token again.
          </p>
        </AnswerPanel>
      }
    >
      <h2 className="wrap-anywhere">{name}</h2>
      <code className="border-input bg-background mt-4 mb-5 block rounded-lg border-[1.5px] px-4 py-3 text-xl tracking-widest break-all select-all">
        {token}
      </code>
      <div className="flex flex-wrap gap-3 max-[701px]:[&>*]:w-full">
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
        <Button onClick={onDone} variant="outline">
          Done
        </Button>
      </div>
      <p className="mb-8 min-[701px]:mb-12" role="status">
        {error || (copied && "Token copied.")}
      </p>
      <div>
        <DetailRow title="Where is the token stored?">
          The Windows app keeps it in Windows Credential Manager. WuWaKit stores
          only a one-way hash on the server, so we can’t show you the token
          again.
        </DetailRow>
      </div>
    </PageGrid>
  );
}
function Pair({
  hasData,
  paired,
  onBusy,
  onToken,
}: {
  hasData: boolean;
  paired: boolean;
  onToken: (result: SyncToken) => void;
  onBusy: (busy: boolean) => void;
}) {
  const pair = useAction(api.devices.pair);
  const { pending, error, run } = useDeviceAction();
  const [name, setName] = useState("");
  const [step, setStep] = useState<"name" | "replace" | "account">("name");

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
          onToken({ name: name.trim(), token: result });
        }
      },
      "Check the current device and start again. Some stored data may already have been removed."
    );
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
          <DialogTitle>Pair a PC</DialogTitle>
          <DialogDescription>
            {paired
              ? "Creating a token revokes the current PC’s token. Its local data stays usable."
              : "Choose a name so you can recognize this PC."}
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
            variant="outline"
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
  const [sync, setSync] = useState<SyncToken>();
  if (sync) {
    return <Token {...sync} onDone={() => setSync(undefined)} />;
  }
  if (!state) {
    return (
      <>
        <h1>Devices</h1>
        <p role="status">Loading devices…</p>
      </>
    );
  }
  const { device, hasData } = state;
  return (
    <PageGrid
      answer={
        <AnswerPanel>
          <Link
            className="hover:text-primary -mt-2 mb-4 inline-flex min-h-11 items-center self-start underline underline-offset-4"
            href={appRoutes.account}
          >
            Back to Account
          </Link>
          {preview}
          <h1 className="wrap-anywhere">
            {device ? `${device.deviceName} is paired` : "No PC paired"}
          </h1>
          <p className="text-muted-foreground">
            {pairingEnabled
              ? `The Windows app can sync scanned gear from ${device ? "this PC" : "your PC"} to your account.`
              : "The Windows app can’t be connected yet."}
          </p>
        </AnswerPanel>
      }
    >
      <h2 className="mb-1.5">Devices</h2>
      {!!device && (
        <p className="text-muted-foreground wrap-anywhere">
          {device.deviceName} ·{" "}
          {device.lastUsedAt === undefined
            ? "Never used"
            : `Last used ${new Date(device.lastUsedAt).toLocaleString()}`}
        </p>
      )}
      {pairingEnabled && (
        <div className="mt-6 mb-8 min-[701px]:mb-12">
          {/* Closing while the token is created would lose the only copy. */}
          <Dialog onOpenChange={(next) => busy || setOpen(next)} open={open}>
            <DialogTrigger
              render={
                <Button className="max-[701px]:w-full" variant="outline" />
              }
            >
              {device ? "Pair another PC" : "Pair a PC"}
            </DialogTrigger>
            {!!open && (
              <DialogContent className="max-h-[90dvh] overflow-y-auto wrap-anywhere">
                <Pair
                  hasData={hasData}
                  onBusy={setBusy}
                  onToken={(result) => {
                    setOpen(false);
                    setSync(result);
                  }}
                  paired={!!device}
                />
              </DialogContent>
            )}
          </Dialog>
        </div>
      )}
      <div>
        {pairingEnabled && (!!device || hasData) && (
          <DetailRow
            title={
              device
                ? "What changes if I pair another PC?"
                : "What changes if I pair a PC?"
            }
          >
            {!!device && "The old PC loses access. "}Pairing clears Echoes,
            weapons and Resonators from your online account. If you choose a
            different game account, it also clears materials and Convene
            history. We ask before removing anything.
          </DetailRow>
        )}
        {!!device && (
          <DetailRow
            className="wrap-anywhere"
            key={device.deviceId}
            title="Remove access"
          >
            {device.deviceName} will stop syncing. You can still use the gear
            stored on that PC.
            <Dialog>
              <DialogTrigger
                render={
                  <Button
                    className="text-foreground mt-4 flex"
                    variant="outline"
                  />
                }
              >
                Remove access for {device.deviceName}
              </DialogTrigger>
              <DialogContent className="max-h-[90dvh] overflow-y-auto wrap-anywhere">
                <DialogTitle>
                  Remove access for {device.deviceName}?
                </DialogTitle>
                <DialogDescription>
                  This PC will stop syncing. Its local data stays usable.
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
                      "Couldn’t remove access. Try again."
                    )
                  }
                  variant="default"
                >
                  {pending ? "Removing access…" : "Confirm removal"}
                </Button>
                {!!error && <p role="alert">{error}</p>}
              </DialogContent>
            </Dialog>
          </DetailRow>
        )}
      </div>
    </PageGrid>
  );
}
export default function Devices() {
  const { data, isPending } = authClient.useSession();
  if (isPending || !data || !process.env.NEXT_PUBLIC_CONVEX_URL) {
    return (
      <PageGrid
        answer={
          <AnswerPanel>
            {preview}
            <h1>Devices</h1>
            {!pairingEnabled && (
              <p className="text-muted-foreground">
                The Windows app can’t be connected yet.
              </p>
            )}
          </AnswerPanel>
        }
      >
        <PersonalView>
          <DevicePanel />
        </PersonalView>
      </PageGrid>
    );
  }
  return (
    <PersonalView>
      <DevicePanel />
    </PersonalView>
  );
}
