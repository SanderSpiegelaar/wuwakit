// @effect-diagnostics unstableApiUsage:off
"use client";

import { useAtom } from "@effect/atom-react";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Atom } from "effect/reactivity";
import { useEffect, useRef, useState } from "react";
import type { Provider } from "@/ai/config";
import {
  clearConfig,
  destination,
  providers,
  readConfig,
  saveConfig,
  subscribe,
} from "@/ai/config";

const initial = { provider: providers[0] as Provider, baseUrl: "", model: "" };
const settings = Atom.make(initial);
const unavailable =
  "Browser storage is unavailable. Saved settings may still be on this device.";

export default function ProviderPage() {
  const [draft, setDraft] = useAtom(settings);
  const { provider, baseUrl, model } = draft;
  const key = useRef<HTMLInputElement>(null);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  const url = destination(provider, baseUrl);

  useEffect(() => {
    function load(empty?: typeof initial) {
      try {
        const saved = readConfig();
        const next = saved ?? empty;
        if (next && key.current) {
          setDraft({
            provider: next.provider,
            model: next.model,
            baseUrl: next.baseUrl,
          });
          key.current.value = saved?.apiKey ?? "";
        }
        return true;
      } catch {
        setMessage(unavailable);
        return false;
      }
    }
    load();
    setReady(true);
    return subscribe((source) => {
      if (load(initial) && source === "storage") {
        setMessage("Settings changed in another tab.");
      }
    });
  }, [setDraft]);

  function reset(next: typeof initial, notice: string) {
    if (key.current) {
      key.current.value = "";
    }
    try {
      clearConfig();
      setDraft(next);
      setMessage(notice);
    } catch {
      setMessage(unavailable);
    }
  }

  function save() {
    try {
      const saved =
        url &&
        saveConfig({
          provider,
          baseUrl: url.href,
          model: model.trim(),
          apiKey: key.current?.value.trim() ?? "",
        });
      setMessage(
        saved
          ? "Saved on this device."
          : "Enter a model and an API key unless your endpoint allows anonymous access."
      );
    } catch {
      setMessage(unavailable);
    }
  }

  return (
    <fieldset className="grid max-w-lg min-w-0 gap-5" disabled={!ready}>
      <h1 className="text-2xl font-semibold">AI provider</h1>
      <label className="grid gap-2 text-sm">
        Provider
        <select
          className="border-input bg-background rounded-lg border p-2"
          onChange={(event) => {
            const choice = providers.find(
              (name) => name === event.target.value
            );
            if (choice) {
              reset(
                { ...initial, provider: choice },
                "Previous settings cleared. Enter a new key if required."
              );
            }
          }}
          value={provider}
        >
          {providers.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      {provider === "Custom" && (
        <label className="grid gap-2 text-sm">
          Base URL
          <Input
            onChange={(event) =>
              reset(
                { ...draft, baseUrl: event.target.value },
                "Previous key cleared. Enter a new key if required."
              )
            }
            type="url"
            value={baseUrl}
          />
        </label>
      )}
      <label className="grid gap-2 text-sm">
        Model
        <Input
          onChange={(event) => {
            setDraft({ ...draft, model: event.target.value });
            setMessage("");
          }}
          value={model}
        />
      </label>
      <label className="grid gap-2 text-sm">
        API key{provider === "Custom" && " (optional)"}
        <Input
          autoComplete="off"
          onChange={() => setMessage("")}
          ref={key}
          type="password"
        />
      </label>
      <div className="bg-muted grid gap-2 rounded-lg p-4 text-sm">
        <p>
          Scripts on this page can read your key in this browser’s local
          storage. Saving sends nothing.
        </p>
        {url ? (
          <p>
            When you request advice,{" "}
            <strong className="break-all">{url.host}</strong> receives your
            prompt and relevant roster, builds, squad damage, Echo upgrades,
            pull history summaries, Waveplate budget and recommendations, along
            with guides and event data.
          </p>
        ) : (
          <p role="alert">
            Use HTTPS or HTTP on loopback only. Remove credentials, query and
            fragment.
          </p>
        )}
      </div>
      <div className="flex gap-3">
        <Button disabled={!url} onClick={save}>
          Save settings
        </Button>
        <Button
          onClick={() => reset(initial, "Settings cleared.")}
          variant="outline"
        >
          Clear settings
        </Button>
      </div>
      {process.env.NEXT_PUBLIC_SOLVER_E2E === "1" && (
        <Button
          onClick={async () => {
            const { runFixture } = await import(
              "../../../e2e/provider-fixture"
            );
            await runFixture(setMessage);
          }}
        >
          Open mock planner
        </Button>
      )}
      <p role="status">{message}</p>
    </fieldset>
  );
}
