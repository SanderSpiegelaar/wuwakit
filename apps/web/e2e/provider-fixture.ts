import { Effect } from "effect";
import { providers, readConfig } from "@/ai/config";
import { providerModel, streamProvider } from "@/ai/provider";
import { runtime } from "@/lib/runtime";

export async function runFixture(show: (text: string) => void) {
  const saved = readConfig();
  const provider = providers.find((name) => name === saved?.model);
  if (
    saved?.provider !== "Custom" ||
    !provider ||
    new URL(saved.baseUrl).hostname !== "127.0.0.2"
  ) {
    return;
  }
  const model = providerModel({ ...saved, provider, model: "test-model" });
  let answer = "";
  await runtime.runPromise(
    streamProvider(
      model,
      "test",
      (delta) => {
        answer += delta;
        show(answer);
      },
      new AbortController().signal
    ).pipe(Effect.catch((message) => Effect.sync(() => show(message))))
  );
}
