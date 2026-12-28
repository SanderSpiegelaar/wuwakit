// @effect-diagnostics unstableApiUsage:off
"use client";

import { useAtom } from "@effect/atom-react";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import { Select } from "@workspace/ui/components/select";
import { Atom } from "effect/reactivity";
import Link from "next/link";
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
import { appRoutes } from "@/app/routes";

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
    <PageGrid
      answer={
        <AnswerPanel>
          <Link
            className="hover:text-primary -mt-2 mb-4 inline-flex min-h-11 items-center self-start underline underline-offset-4"
            href={appRoutes.account}
          >
            Back to Account
          </Link>
          <h1>AI provider</h1>
          <p className="text-muted-foreground">
            AI advice is planned. You can save your own key now. Builds and
            imports work without AI.
          </p>
        </AnswerPanel>
      }
    >
      <fieldset className="min-w-0" disabled={!ready}>
        <legend className="sr-only">Provider settings</legend>
        <div className="mb-6 grid gap-[18px]">
          <label className="grid min-w-0 gap-2 font-semibold">
            Provider
            <Select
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
            </Select>
          </label>
          {provider === "Custom" && (
            <label className="grid min-w-0 gap-2 font-semibold">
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
          <label className="grid min-w-0 gap-2 font-semibold">
            Model
            <Input
              autoComplete="off"
              onChange={(event) => {
                setDraft({ ...draft, model: event.target.value });
                setMessage("");
              }}
              value={model}
            />
          </label>
          <label className="grid min-w-0 gap-2 font-semibold">
            API key{provider === "Custom" && " (optional)"}
            <Input
              autoComplete="off"
              onChange={() => setMessage("")}
              ref={key}
              type="password"
            />
          </label>
          <p className="text-muted-foreground wrap-anywhere">
            Your key stays in this browser’s local storage.
            {url && (
              <>
                {" "}
                When you ask for advice, your browser will send it directly to{" "}
                <strong>{url.host}</strong>.
              </>
            )}{" "}
            Saving sends nothing.
          </p>
          {!url && (
            <p role="alert">
              Use HTTPS or HTTP on loopback only. Remove credentials, query and
              fragment.
            </p>
          )}
        </div>
        <p className="mb-4 empty:mb-0" role="status">
          {ready ? message : "Loading settings…"}
        </p>
        <div className="mb-8 flex flex-wrap gap-3 min-[701px]:mb-12 max-[701px]:[&>*]:w-full">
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
      </fieldset>
      <div>
        <DetailRow title="Who can read my key?">
          Scripts on this page can read your saved key. WuWaKit servers never
          receive it. Use Clear settings to remove it.
        </DetailRow>
        <DetailRow title="What will my provider receive?">
          Your provider will receive your IP address, your question and relevant
          game data. This can include your roster, builds, squad damage, Echo
          upgrades, Convene summaries, Waveplate budget and recommendations,
          along with guides and event data.
        </DetailRow>
      </div>
      {process.env.NEXT_PUBLIC_SOLVER_E2E === "1" && (
        <Button
          className="mt-8"
          disabled={!ready}
          onClick={async () => {
            const { runFixture } = await import(
              "../../../../e2e/provider-fixture"
            );
            await runFixture(setMessage);
          }}
          variant="outline"
        >
          Open mock planner
        </Button>
      )}
    </PageGrid>
  );
}
