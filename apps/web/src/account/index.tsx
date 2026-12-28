"use client";

// @effect-diagnostics unstableApiUsage:off
import { RegistryContext } from "@effect/atom-react";
import { Button } from "@workspace/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog";
import type { FunctionReturnType } from "convex/server";
import { Effect } from "effect";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { createContext, use, useEffect, useId, useMemo, useState } from "react";
import { PersonalView, SignInLink } from "@/app/account";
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
      setSnapshot(undefined);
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
    solution: typeof current === "object" ? current : undefined,
    invalid: current === "invalid",
    stopped: current === "stopped" && (
      <p role="alert">
        The solver stopped before it could check these records.{" "}
        <Button onClick={() => setAttempt((n) => n + 1)} variant="outline">
          Try again
        </Button>
      </p>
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
      {account.gaps.length > 0 && (
        <details
          className="my-3 text-sm wrap-anywhere"
          onToggle={(event) => setExpanded(event.currentTarget.open)}
          open={expanded}
        >
          <summary>Unknown required fields ({account.gaps.length})</summary>
          <ul>
            {!!expanded &&
              account.gaps.map(({ record, path }) => (
                <li key={JSON.stringify([record, path])}>
                  {record.kind} {record.id} · {path}
                </li>
              ))}
          </ul>
        </details>
      )}
      {children}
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
      {!!invalid && <p role="alert">Could not validate synced records.</p>}
      {children}
    </Records>
  );
}

const ImportFixture =
  process.env.NEXT_PUBLIC_SOLVER_E2E === "1"
    ? dynamic(() => import("../../e2e/account-fixture"))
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
  const { solution, invalid, stopped } = useSnapshot(json);
  if (stopped) {
    return stopped;
  }
  if (stored === null || invalid) {
    return (
      <p role="alert">
        This import is unreadable or needs a newer version of WuWaKit. It has
        been left untouched.
      </p>
    );
  }
  if (stored === undefined) {
    return <p role="status">Loading import…</p>;
  }
  if (json === undefined) {
    return (
      <>
        {!!ImportFixture && <ImportFixture />}
        <p>No account imported on this device.</p>
      </>
    );
  }
  if (solution?.result !== null) {
    return (
      <p role="status">
        {patch === null
          ? "Load game data to validate this import."
          : "Checking import…"}
      </p>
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
        records: solution.document,
        revision: json,
        loading: false,
        gaps: solution.gaps,
      }}
    >
      {!!ImportFixture && <ImportFixture revision={json} />}
      <Dialog>
        <DialogTrigger render={<Button variant="outline" />}>
          Delete import
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Delete the imported account?</DialogTitle>
          <DialogDescription>
            This removes the import from this device. Your synced account stays
            unchanged.
          </DialogDescription>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <DialogClose
            onClick={() => remove(json)}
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
      {children}
    </Records>
  );
}

export function AccountView({ children }: { children: ReactNode }) {
  const { data, isPending } = authClient.useSession();
  const [choice, setChoice] = useState<Source | undefined>(undefined);
  if (isPending) {
    return <p role="status">Checking session…</p>;
  }
  const source = choice ?? (data ? "synced" : "local");
  return (
    <>
      <div className="my-4 flex flex-wrap gap-2">
        <Button
          aria-pressed={source === "synced"}
          onClick={() => setChoice("synced")}
          variant={source === "synced" ? "default" : "outline"}
        >
          My account
        </Button>
        <Button
          aria-pressed={source === "local"}
          onClick={() => setChoice("local")}
          variant={source === "local" ? "default" : "outline"}
        >
          Imported on this device
        </Button>
      </div>
      {source === "synced" ? (
        <PersonalView>
          <Synced>{children}</Synced>
        </PersonalView>
      ) : (
        <>
          {!data && <SignInLink />}
          <Local>{children}</Local>
        </>
      )}
    </>
  );
}
