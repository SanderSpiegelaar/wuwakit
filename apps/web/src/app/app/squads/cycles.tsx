import { DetailRow } from "@workspace/ui/components/page-grid";
import { ConvexClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { api } from "../../../../../../convex/_generated/api";
import type { CycleStage } from "../../../../../../packages/shared-types/src/generated/CycleStage";
import type { Element } from "../../../../../../packages/shared-types/src/generated/Element";
import type { EndgameStage } from "../../../../../../packages/shared-types/src/generated/EndgameStage";

type Cycle = FunctionReturnType<
  typeof api.gameData.activeCycles
>["page"][number];
const modes = {
  tower_of_adversity: "Tower of Adversity",
  whimpering_wastes: "Whimpering Wastes",
  doubled_pawns_matrix: "Doubled Pawns Matrix",
};
const order = Object.keys(modes) as Cycle["mode"][];

export interface Stage {
  cycle: Cycle;
  enemy: CycleStage;
  label: string;
}

function subscribe(
  client: ConvexClient,
  mode: Cycle["mode"],
  now: { utc: number; server: number },
  publish: (rows: Cycle[] | null) => void,
  cursor: string | null = null,
  rows: Cycle[] = []
): () => void {
  let stopNext: (() => void) | undefined;
  const stop = client.onUpdate(
    api.gameData.activeCycles,
    { mode, now, cursor },
    (result) => {
      stopNext?.();
      const cycles = rows.concat(result.page);
      if (result.isDone) {
        publish(cycles);
      } else {
        stopNext = subscribe(
          client,
          mode,
          now,
          publish,
          result.continueCursor,
          cycles
        );
      }
    },
    () => {
      stopNext?.();
      publish(null);
    }
  );
  return () => {
    stopNext?.();
    stop();
  };
}

export function useStages(offset: number, hash: string) {
  const [bundleUrl, setBundleUrl] = useState<string>();
  const [utc, setUtc] = useState(Date.now);
  const [client, setClient] = useState<ConvexClient>();
  const [result, setResult] = useState<{
    offset: number;
    minute: number;
    cycles: Cycle[];
    failed: boolean;
  } | null>(null);
  const minute = utc - (utc % 60_000);
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!url) {
      return;
    }
    const connection = new ConvexClient(url);
    setClient(connection);
    const stop = connection.onUpdate(
      api.gameData.activeVersion,
      {},
      (version) => {
        setBundleUrl(
          version?.gameDataHash.toLowerCase() === hash
            ? version.gameDataUrl
            : undefined
        );
      },
      () => setBundleUrl(undefined)
    );
    return () => {
      stop();
      void connection.close();
    };
  }, [hash]);
  useEffect(() => {
    if (!client) {
      return;
    }
    const pages = new Map<Cycle["mode"], Cycle[] | null>();
    const stops = order.map((mode) =>
      subscribe(
        client,
        mode,
        { utc: minute, server: minute + offset },
        (rows) => {
          pages.set(mode, rows);
          const failed = order.some((key) => pages.get(key) === null);
          if (failed || pages.size === order.length) {
            setResult({
              minute,
              offset,
              failed,
              cycles: order.flatMap((key) => pages.get(key) ?? []),
            });
          }
        }
      )
    );
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }, [client, minute, offset]);
  const current =
    result?.minute === minute && result.offset === offset ? result : undefined;
  const cycles = current?.cycles ?? [];
  const next = Math.min(
    minute + 60_000,
    ...cycles
      .map((row) => row.endsAt - (row.endsBasis === "server" ? offset : 0))
      .filter((end) => end > utc)
  );
  useEffect(() => {
    const refresh = () => setUtc(Date.now());
    const timer = setTimeout(refresh, next - Date.now());
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [next]);
  const now = { utc, server: utc + offset };
  const stages = new Map<string, Stage>();
  for (const cycle of cycles) {
    if (
      now[cycle.startsBasis] < cycle.startsAt ||
      now[cycle.endsBasis] >= cycle.endsAt
    ) {
      continue;
    }
    const data: Record<string, CycleStage> = JSON.parse(cycle.stagesJson);
    for (const [key, enemy] of Object.entries(data)) {
      const id = [cycle.mode, cycle.cycleId, key]
        .map(encodeURIComponent)
        .join("/");
      stages.set(id, { cycle, enemy, label: `${modes[cycle.mode]} · ${key}` });
    }
  }
  const failed = !process.env.NEXT_PUBLIC_CONVEX_URL || !!current?.failed;
  return {
    stages,
    bundleUrl,
    failed,
    loading: current === undefined && !!process.env.NEXT_PUBLIC_CONVEX_URL,
  };
}

const elements: Element[] = [
  "glacio",
  "fusion",
  "electro",
  "aero",
  "spectro",
  "havoc",
];

function Enemy({ name, stats }: { name: string; stats: EndgameStage }) {
  return (
    <li>
      {name} · Level {stats.enemyLevel ?? "unknown"} · Base DEF{" "}
      {stats.enemyBaseDef ?? "unknown"}
      <p>
        Resistances:{" "}
        {elements
          .map((element) => {
            const value = stats.resistances?.[element];
            return `${element} ${value === undefined ? "unknown" : `${value}%`}`;
          })
          .join(", ")}
      </p>
    </li>
  );
}

export function StageDetails({ stage }: { stage: Stage }) {
  const { cycle, enemy } = stage;
  const buffs: string[] = JSON.parse(cycle.buffsJson);
  return (
    <DetailRow title="Stage details">
      <p>
        Ends{" "}
        {new Date(cycle.endsAt).toISOString().slice(0, 16).replace("T", " ")}{" "}
        {cycle.endsBasis === "utc" ? "UTC" : "server time"}
      </p>
      <p>Source: Encore · Cycle {cycle.cycleId}</p>
      <ul className="my-4 space-y-3">
        <Enemy name="Primary enemy unknown" stats={enemy} />
        {Object.entries(enemy.otherEnemies ?? {}).map(([name, stats]) => (
          <Enemy key={name} name={name} stats={stats} />
        ))}
      </ul>
      <p className="text-foreground mb-2 font-medium">
        Cycle buffs are shown but not calculated.
      </p>
      {buffs.length ? buffs.map((buff) => <p key={buff}>{buff}</p>) : "Unknown"}
    </DetailRow>
  );
}
