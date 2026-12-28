import { useEffect, useRef, useState } from "react";
import type { TuningOdds } from "../../../../packages/shared-types/src/generated/TuningOdds";
import type { TuningOddsRequest } from "../../../../packages/shared-types/src/generated/TuningOddsRequest";
import type { openCalculator } from "./tuning";
import { sample } from "./tuning-example";

type Answer =
  | { odds: TuningOdds }
  | { path: string; message: string }
  | "loading"
  | "failed";
export function useTuning(request: TuningOddsRequest | undefined) {
  const [answer, setAnswer] = useState<Answer>({ odds: sample });

  const client = useRef<ReturnType<typeof openCalculator> | null>(null);
  useEffect(() => () => client.current?.close(), []);
  useEffect(() => {
    if (!request) {
      return;
    }
    let active = true;
    setAnswer("loading");
    import("./tuning")
      .then(async (module) => {
        if (!active) {
          return;
        }
        client.current ??= module.openCalculator();
        const odds = await client.current.calculate(request);
        if (active) {
          setAnswer({ odds });
        }
      })
      .catch((error) => {
        if (!active) {
          return;
        }
        if (
          ["level", "current", "wanted"].includes(error?.path) &&
          typeof error.message === "string"
        ) {
          setAnswer({ path: error.path, message: error.message });
          return;
        }
        client.current?.close();
        client.current = null;
        setAnswer("failed");
      });
    return () => {
      active = false;
    };
  }, [request]);
  return answer;
}
