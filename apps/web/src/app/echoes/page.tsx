"use client";

import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useQuery } from "convex/react";
import { AudioLines } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { AccountView, useAccount } from "@/account";
import { useAllPages } from "@/account/pages";
import { readCache } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { api } from "../../../../../convex/_generated/api";
import type { EchoItem } from "../../../../../packages/shared-types/src/generated/EchoItem";
import type { Entity } from "../../../../../packages/shared-types/src/generated/Entity";
import type { GameDataBundle } from "../../../../../packages/shared-types/src/generated/GameDataBundle";

import { EmptyState } from "../empty-state";
import { catalog, flag, iconUrl, owner, stat, substats } from "./display";

function useCatalog(kind: "echo" | "resonator" | "sonata") {
  const { results } = useAllPages(api.gameData.entitiesByKind, { kind });
  return useMemo(() => catalog(results), [results]);
}

function EchoName({
  id,
  name,
  src,
}: {
  id: number;
  name?: string;
  src?: string;
}) {
  const [failed, setFailed] = useState<string>();
  const icon = failed === src ? undefined : src;
  return (
    <span className="flex items-center gap-2 font-medium">
      {!!icon && (
        <Image
          alt=""
          className="shrink-0 rounded-lg"
          height={40}
          onError={() => setFailed(src)}
          src={icon}
          unoptimized
          width={40}
        />
      )}
      <span>
        {name || `#${id}`}
        {!!name && !icon && (
          <span className="text-muted-foreground block text-xs">#{id}</span>
        )}
      </span>
    </span>
  );
}

const features = tableFeatures({});
const column = createColumnHelper<typeof features, EchoItem>();

function SyncedInventory({ data }: { data: EchoItem[] }) {
  const bundleUrl = useQuery(api.gameData.activeVersion)?.gameDataUrl;
  const echoes = useCatalog("echo");
  const sonatas = useCatalog("sonata");
  const resonators = useCatalog("resonator");
  return (
    <Inventory
      bundleUrl={bundleUrl}
      data={data}
      echoes={echoes}
      resonators={resonators}
      sonatas={sonatas}
    />
  );
}

function byId(rows: { id: number; entity: Entity }[]) {
  return new Map(rows.map(({ id, entity }) => [id, entity]));
}

// Names come from the stored bundle, so a local import requests no icons and needs no session.
function LocalInventory({ data }: { data: EchoItem[] }) {
  const patch = use(ActivePatch);
  const [entities, setEntities] = useState<GameDataBundle["entities"]>();
  useEffect(() => {
    let closed = false;
    readCache().then(
      (entries) => {
        const bytes = entries.find(
          (entry) => entry.patch.hash === patch?.hash
        )?.bytes;
        if (bytes && !closed) {
          const bundle: GameDataBundle = JSON.parse(
            new TextDecoder().decode(bytes)
          );
          setEntities(bundle.entities);
        }
      },
      () => {
        // Without a readable cache the catalog IDs stay visible.
      }
    );
    return () => {
      closed = true;
    };
  }, [patch]);
  const names = useMemo(
    () =>
      entities && {
        echoes: byId(entities.echoes),
        sonatas: byId(entities.sonatas),
        resonators: byId(entities.resonators),
      },
    [entities]
  );
  return <Inventory data={data} {...names} />;
}

const empty = catalog([]);
function Inventory({
  data,
  bundleUrl,
  echoes = empty,
  sonatas = empty,
  resonators = empty,
}: {
  data: EchoItem[];
  bundleUrl?: string;
  echoes?: ReturnType<typeof catalog>;
  sonatas?: ReturnType<typeof catalog>;
  resonators?: ReturnType<typeof catalog>;
}) {
  const columns = useMemo(
    () =>
      column.columns([
        column.accessor("echoId", {
          header: "Echo",
          cell: ({ row }) => {
            const id = row.original.echoId;
            const entity = echoes.get(id);
            return (
              <EchoName
                id={id}
                name={entity?.names.en}
                src={iconUrl(bundleUrl, entity?.assetKeys?.[0])}
              />
            );
          },
        }),
        column.accessor("sonataId", {
          header: "Sonata",
          cell: ({ row }) => {
            const { sonataId } = row.original;
            return sonataId === undefined
              ? "Unknown"
              : sonatas.get(sonataId)?.names.en || `#${sonataId}`;
          },
        }),
        column.accessor((item) => item.cost ?? "Unknown", { header: "Cost" }),
        column.accessor((item) => item.level ?? "Unknown", { header: "Level" }),
        column.accessor(
          (item) => (item.mainStat ? stat(item.mainStat) : "Unknown"),
          { header: "Main stat" }
        ),
        column.accessor((item) => substats(item.substats), {
          header: "Substats",
        }),
        column.accessor("equippedBy", {
          cell: ({ row }) => owner(row.original.equippedBy, resonators),
          header: "Owner",
        }),
        column.accessor((item) => flag(item.locked), { header: "Locked" }),
        column.accessor((item) => flag(item.discarded), {
          header: "Discarded",
        }),
      ]),
    [echoes, bundleUrl, resonators, sonatas]
  );
  const table = useTable({
    features,
    columns,
    data,
    getRowId: (item) => item.instanceId,
  });
  const { rows } = table.getRowModel();
  const scroll = useRef<HTMLElement>(null);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => 76,
    getItemKey: (index) => rows[index]?.id ?? index,
    overscan: 5,
  });
  const visible = virtual.getVirtualItems();
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: End must track the final row while its height is measured.
    <section
      aria-label="Echo inventory"
      className="bg-card max-h-[65dvh] overflow-auto rounded-xl border focus-visible:outline-2"
      onKeyDown={(event) => {
        if (event.key === "End") {
          event.preventDefault();
          virtual.scrollToEnd();
        }
      }}
      ref={scroll}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the virtual rows and columns.
      tabIndex={0}
    >
      <table
        aria-label="Echoes"
        aria-rowcount={rows.length + 1}
        className="w-full min-w-[72rem] table-fixed text-left text-sm tabular-nums [&_:is(th,td)]:p-3 [&_:is(th,td):first-child]:w-48 [&_:is(th,td):nth-child(2)]:w-40 [&_:is(th,td):nth-child(6)]:w-60"
      >
        <thead className="bg-muted sticky top-0">
          {table.getHeaderGroups().map((group) => (
            <tr aria-rowindex={1} key={group.id}>
              {group.headers.map((header) => (
                <th key={header.id} scope="col">
                  <table.FlexRender header={header} />
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          <tr inert style={{ height: visible[0]?.start }} />
          {visible.map(({ index, key }) => {
            const row = rows[index];
            return (
              row && (
                <tr
                  aria-rowindex={index + 2}
                  className="border-t wrap-anywhere"
                  data-index={index}
                  key={key}
                  ref={virtual.measureElement}
                >
                  {row.getAllCells().map((cell) => (
                    <td key={cell.id}>
                      <table.FlexRender cell={cell} />
                    </td>
                  ))}
                </tr>
              )
            );
          })}
          <tr
            inert
            style={{
              height: virtual.getTotalSize() - (visible.at(-1)?.end ?? 0),
            }}
          />
        </tbody>
      </table>
    </section>
  );
}

function EchoList() {
  const { records, loading, source } = useAccount();
  const results = records.echoes;
  if (loading && !results.length) {
    return <p role="status">Loading Echoes…</p>;
  }
  if (!results.length && source === "local") {
    return (
      <EmptyState icon={AudioLines} title="No Echoes to show">
        This import has no Echoes.
      </EmptyState>
    );
  }
  if (!results.length) {
    return (
      <EmptyState icon={AudioLines} title="No Echoes to show">
        Pair your desktop on the{" "}
        <Link className="underline" href="/devices">
          Devices page
        </Link>{" "}
        to sync your Echoes.
      </EmptyState>
    );
  }
  return (
    <>
      <p className="text-muted-foreground my-3 text-sm" role="status">
        {results.length} {results.length === 1 ? "Echo" : "Echoes"}
        {!!loading && " · Loading more…"}
      </p>
      {source === "local" ? (
        <LocalInventory data={results} />
      ) : (
        <SyncedInventory data={results} />
      )}
    </>
  );
}

export default function EchoBag() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Echo bag</h1>
      <AccountView>
        <EchoList />
      </AccountView>
    </>
  );
}
