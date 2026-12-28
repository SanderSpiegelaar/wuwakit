"use client";

import { RegistryContext } from "@effect/atom-react";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog";
import { DetailRow } from "@workspace/ui/components/page-grid";
import type { FunctionReturnType } from "convex/server";
import { Effect } from "effect";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { ReactNode } from "react";
import { createContext, use, useEffect, useId, useMemo, useState } from "react";
import { PersonalView, SignInLink } from "@/app/(app)/account";
import { EmptyState } from "@/app/empty-state";
// @effect-diagnostics unstableApiUsage:off
import { appRoutes } from "@/app/routes";
import { ActivePatch } from "@/game-data/status";
import { authClient } from "@/lib/auth-client";
import { runtime } from "@/lib/runtime";
import type { Solution } from "@/workers/solver-client";
import { Solver } from "@/workers/solver-client";
import { api } from "../../../../convex/_generated/api";
import type { WosDocument } from "../../../../packages/shared-types/src/generated/WosDocument";
import { deleteLocalAccount, readLocal, subscribe } from "./local";
import { useAllPages } from "./pages";

type Source = "local" | "synced";
interface Account {
  gaps: Solution["gaps"];
  loading: boolean;
  records: {
    echoes: WosDocument["echoes"];
    weapons: WosDocument["weapons"];
    resonators: FunctionReturnType<typeof api.account.listResonators>["page"];
  };
  revision?: string;
  source: Source;
}

const AccountContext = createContext<Account | null>(null);
export function useAccount() {
  const account = use(AccountContext);
  if (!account) {
    throw new Error("useAccount requires AccountView");
  }
  return account;
}

function Notice({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-[680px]">
      <EmptyState action={action} title={title}>
        {children}
      </EmptyState>
    </div>
  );
}

function useSnapshot(input?: string | Account["records"]) {
  const patch = use(ActivePatch);
  const registry = use(RegistryContext);
  const key = useId();
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    input: typeof input;
    patch: typeof patch;
    solution: Solution | "invalid" | "stopped";
  }>();
  useEffect(() => {
    if (attempt > 0) {
      setSnapshot((previous) =>
        previous?.solution === "stopped" ? undefined : previous
      );
    }
    if (!patch || input === undefined) {
      return;
    }
    const controller = new AbortController();
    runtime
      .runPromise(
        Effect.gen(function* () {
          const solver = yield* Solver;
          let account = input;
          if (typeof account !== "string") {
            const bundle = yield* solver.bundle(patch);
            account = JSON.stringify({
              schemaVersion: bundle.requiredWosSchemaVersion,
              patch: bundle.patch,
              ...account,
            });
          }
          return yield* solver.solve(
            key,
            patch,
            { account, request: null, requested: [] },
            registry
          );
        }).pipe(
          // Rust gives a cause when it refuses the account. A crash has none.
          Effect.catch((error) =>
            Effect.succeed<"invalid" | "stopped">(
              error.cause ? "invalid" : "stopped"
            )
          )
        ),
        { signal: controller.signal }
      )
      .then(
        (solution) => setSnapshot({ input, patch, solution }),
        () => undefined
      );
    return () => controller.abort();
  }, [attempt, input, key, patch, registry]);
  const current =
    snapshot && snapshot.input === input && snapshot.patch === patch
      ? snapshot.solution
      : undefined;
  return {
    // A recheck may keep the editor mounted. Always pair records with
    // the exact JSON that passed validation, including for deletion.
    local:
      snapshot &&
      snapshot.patch === patch &&
      typeof snapshot.input === "string" &&
      typeof snapshot.solution === "object" &&
      snapshot.solution.result === null
        ? { revision: snapshot.input, ...snapshot.solution }
        : undefined,
    solution: typeof current === "object" ? current : undefined,
    invalid: current === "invalid",
    stopped: current === "stopped" && (
      <Notice
        action={
          <Button onClick={() => setAttempt((n) => n + 1)} variant="outline">
            Try again
          </Button>
        }
        title="Gear check interrupted"
      >
        <p role="alert">
          The calculation stopped before we could check your gear.
        </p>
      </Notice>
    ),
  };
}

function Records({
  children,
  account,
}: {
  children: ReactNode;
  account: Account;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <AccountContext value={account}>
      {children}
      {account.gaps.length > 0 && (
        <DetailRow
          className="mt-8 text-[0.9375rem]"
          onToggle={(event) => setExpanded(event.currentTarget.open)}
          open={expanded}
          title="Missing details"
          value={account.gaps.length}
        >
          <ul>
            {!!expanded &&
              account.gaps.map(({ record, path }) => (
                <li key={JSON.stringify([record, path])}>
                  {record.kind} {record.id} · {path}
                </li>
              ))}
          </ul>
        </DetailRow>
      )}
    </AccountContext>
  );
}

export function useSyncedRecords() {
  const echoes = useAllPages(api.account.listEchoes, {});
  const weapons = useAllPages(api.account.listWeapons, {});
  const resonators = useAllPages(api.account.listResonators, {});
  const loading = [echoes, weapons, resonators].some(
    (page) => page.status !== "Exhausted"
  );
  const records = useMemo(
    () => ({
      echoes: echoes.results,
      weapons: weapons.results,
      resonators: resonators.results,
    }),
    [echoes.results, weapons.results, resonators.results]
  );
  return { loading, records };
}

function Synced({ children }: { children: ReactNode }) {
  const { loading, records } = useSyncedRecords();
  const { solution, invalid, stopped } = useSnapshot(
    loading ? undefined : records
  );
  return (
    <Records
      account={{
        source: "synced",
        records,
        loading,
        gaps: solution?.gaps ?? [],
      }}
    >
      {stopped}
      {!!invalid && (
        <Notice title="We couldn’t check your gear">
          <p role="alert">
            Some account records couldn’t be read and remain unchanged.
          </p>
        </Notice>
      )}
      {children}
    </Records>
  );
}

// `loading` keeps the page visible while the fixture downloads.
const ImportFixture =
  process.env.NEXT_PUBLIC_SOLVER_E2E === "1"
    ? dynamic(() => import("../../e2e/account-fixture"), {
        loading: () => null,
      })
    : undefined;

function Local({ children }: { children: ReactNode }) {
  const patch = use(ActivePatch);
  const [stored, setStored] = useState<{ json?: string } | null | undefined>(
    undefined
  );
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let closed = false;
    function refresh() {
      runtime.runPromise(readLocal).then(
        (value) => {
          if (!closed) {
            setStored({ json: value });
          }
        },
        () => {
          if (!closed) {
            setStored(null);
          }
        }
      );
    }
    const unsubscribe = subscribe(refresh);
    refresh();
    return () => {
      closed = true;
      unsubscribe();
    };
  }, []);
  const json = stored?.json;
  const { local, invalid, stopped } = useSnapshot(json);
  if (stopped) {
    return stopped;
  }
  if (stored === null || invalid) {
    return (
      <Notice title="This import couldn’t open">
        <p role="alert">
          It is unreadable or needs a newer version of WuWaKit. It has been left
          untouched.
        </p>
      </Notice>
    );
  }
  if (stored === undefined) {
    return (
      <Notice title="Loading your import">
        <p role="status">We’re reading the gear saved in this browser.</p>
      </Notice>
    );
  }
  if (json === undefined) {
    return (
      <>
        {!!ImportFixture && <ImportFixture />}
        <Notice
          action={
            <Link className={buttonVariants()} href={appRoutes.importGear}>
              Import my gear
            </Link>
          }
          title="No gear yet"
        >
          No account imported on this device. Import a JSON backup to see your
          own gear. You don’t need to sign in.
        </Notice>
      </>
    );
  }
  if (!local) {
    return (
      <Notice
        title={patch === null ? "Game data needed" : "Checking your import"}
      >
        <p role="status">
          {patch === null
            ? "We need game data to check this import."
            : "We’re checking your gear against the game data."}
        </p>
      </Notice>
    );
  }
  function remove(revision: string) {
    runtime
      .runPromise(deleteLocalAccount(revision))
      .catch(() => setFailed(true));
  }
  return (
    <Records
      account={{
        source: "local",
        records: local.document,
        revision: local.revision,
        loading: local.revision !== json,
        gaps: local.gaps,
      }}
    >
      {!!ImportFixture && <ImportFixture revision={local.revision} />}
      {children}
      <Dialog>
        <DialogTrigger
          render={
            <Button
              className="text-muted-foreground mt-6 px-0"
              size="sm"
              variant="link"
            />
          }
        >
          Delete import
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Delete this import?</DialogTitle>
          <DialogDescription>
            This removes the gear from this browser. Your synced gear stays
            unchanged.
          </DialogDescription>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <DialogClose
            onClick={() => remove(local.revision)}
            render={<Button variant="destructive" />}
          >
            Confirm deletion
          </DialogClose>
        </DialogContent>
      </Dialog>
      {!!failed && (
        <p role="alert">
          Could not delete the import. Check for changes in another tab.
        </p>
      )}
    </Records>
  );
}

export function AccountView({ children }: { children: ReactNode }) {
  const { data, isPending } = authClient.useSession();
  const [choice, setChoice] = useState<Source | undefined>(undefined);
  if (isPending) {
    return (
      <Notice title="Checking your sign-in">
        <p role="status">We’re checking whether you’re signed in.</p>
      </Notice>
    );
  }
  const source = choice ?? (data ? "synced" : "local");
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-6 text-[0.9375rem]">
        {(["synced", "local"] as const).map((value) => (
          <button
            aria-pressed={source === value}
            className="text-muted-foreground decoration-primary hover:text-foreground aria-pressed:text-foreground min-h-11 font-medium decoration-2 underline-offset-[9px] aria-pressed:underline"
            key={value}
            onClick={() => setChoice(value)}
            type="button"
          >
            {value === "synced" ? "My account" : "Imported on this device"}
          </button>
        ))}
        {!data && source === "local" && <SignInLink quiet />}
      </div>
      {source === "local" && <Local>{children}</Local>}
      {source === "synced" && !!data && (
        <PersonalView>
          <Synced>{children}</Synced>
        </PersonalView>
      )}
      {source === "synced" && !data && (
        <Notice action={<SignInLink />} title="Sign in to see your gear">
          You can use gear imported on this device without signing in.
        </Notice>
      )}
    </>
  );
}
