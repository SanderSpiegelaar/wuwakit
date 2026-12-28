import { Effect } from "effect";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAccount } from "@/account";
import { streamAnswer } from "@/ai/answer";
import { readConfig, subscribe } from "@/ai/config";
import { providerModel } from "@/ai/provider";
import { runtime } from "@/lib/runtime";
import type { AccountDiagnostic } from "../../../../../../../packages/shared-types/src/generated/AccountDiagnostic";
import type { GameDataBundle } from "../../../../../../../packages/shared-types/src/generated/GameDataBundle";
import { details } from "../../builds/swaps";
import type { Action } from "./use-diagnostic";

function settings() {
  try {
    return readConfig();
  } catch {
    // Browser storage may be disabled.
  }
}

function destination() {
  const config = settings();
  if (config) {
    return `${config.provider} · ${new URL(config.baseUrl).host}`;
  }
}

const actions = {
  endgame: "Endgame advice",
  pulls: "Pull advice",
  farming: "weekly farming plan",
  cleanup: "Echo bag cleanup",
} as const;
interface Answer {
  action: Action;
  data: AccountDiagnostic;
  sections: string[];
  status: string;
}

export function useAdvice(
  action: Action,
  data: AccountDiagnostic | undefined,
  bundle: GameDataBundle
) {
  const { records } = useAccount();
  const [provider, setProvider] = useState<string | undefined>(undefined);
  const [answer, setAnswer] = useState<Answer | undefined>(undefined);
  const [running, setRunning] = useState(false);
  const active = useRef<AbortController | null>(null);
  const stop = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setRunning(false);
    setAnswer((old) => old && { ...old, status: "Stopped." });
  }, []);
  useEffect(() => {
    setProvider(destination());
    return subscribe(() => {
      if (active.current) {
        stop();
      }
      setProvider(destination());
    });
  }, [stop]);
  useEffect(() => {
    if (answer && answer.data !== data && running) {
      stop();
    }
  }, [data, answer, running, stop]);
  useEffect(() => () => active.current?.abort(), []);
  function start() {
    if (
      action === "endgame" &&
      !Object.values(data?.activeEndgame ?? {}).some(
        (cycle) => cycle.cycleEndsAt > Date.now()
      )
    ) {
      return;
    }
    const config = settings();
    if (!(data && config && provider === destination()) || active.current) {
      setProvider(destination());
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setRunning(true);
    setAnswer({ action, data, sections: [], status: "Waiting for advice…" });
    function finish(status: string) {
      if (controller.signal.aborted) {
        return;
      }
      active.current = null;
      setRunning(false);
      setAnswer((old) => old && { ...old, status });
    }
    const failure = "Couldn’t start a request. Check your provider settings.";
    try {
      const request = streamAnswer(
        providerModel(config),
        actions[action],
        data,
        bundle.entities,
        (section) => {
          if (!controller.signal.aborted) {
            setAnswer(
              (old) =>
                old && {
                  ...old,
                  status: "Receiving advice…",
                  sections: [...old.sections, section],
                }
            );
          }
        },
        controller.signal,
        (id) => {
          const item =
            records.echoes.find((e) => e.instanceId === id) ??
            records.weapons.find((w) => w.instanceId === id);
          return item
            ? `${details(bundle, item)} · ${id.slice(-8)}`
            : undefined;
        }
      );
      runtime
        .runPromise(
          request.pipe(
            Effect.match({
              onFailure: (message) => message,
              onSuccess: () => "",
            })
          )
        )
        .then(finish, () => finish(failure));
    } catch {
      finish(failure);
    }
  }
  return {
    provider,
    start,
    stop,
    running,
    answer: answer && answer.data === data ? answer : undefined,
    outdated: !!answer && answer.action === action && answer.data !== data,
  };
}
