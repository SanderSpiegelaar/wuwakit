"use client";

import {
  createColumnHelper,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { AnswerPanel, PageGrid } from "@workspace/ui/components/page-grid";
import { useQuery } from "convex/react";
import { AudioLines } from "lucide-react";
import Link from "next/link";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import {
  Fragment,
  Suspense,
  use,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AccountView, useAccount } from "@/account";
import { useAllPages } from "@/account/pages";
import { EmptyState } from "@/app/empty-state";
import { appRoutes } from "@/app/routes";
import { ActivePatch } from "@/game-data/status";
import { useBundle } from "@/game-data/use-bundle";
import { api } from "../../../../../../convex/_generated/api";
import type { EchoItem } from "../../../../../../packages/shared-types/src/generated/EchoItem";
import type { Entity } from "../../../../../../packages/shared-types/src/generated/Entity";
import type { Chances } from "./build-chance";
import { BuildChance } from "./build-chance";
import { useBag } from "./controls";
import { Bars, EchoDetail, EchoIcon, Legend } from "./details";
import { catalog, stat, substats } from "./display";
import { unavailable } from "./next-tune";
import { useChances } from "./use-chances";

function useCatalog(kind: "echo" | "resonator" | "sonata") {
  const { results } = useAllPages(api.gameData.entitiesByKind, { kind });
  return useMemo(() => catalog(results), [results]);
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

// Names come from the active bundle, so a local import requests no icons and needs no session.
function LocalInventory({ data }: { data: EchoItem[] }) {
  const patch = use(ActivePatch);
  const entities = useBundle(patch)?.entities;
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
  const { loading } = useAccount();
  const [selected, setSelected] = useState<string>();
  const { chances, cost, updating, setVisible, retry } = useChances(selected);
  const { controls, matches, clear, byTuning } = useBag(
    data,
    echoes,
    sonatas,
    resonators,
    chances
  );
  const remaining = matches.filter(
    (echo) => !chances.has(echo.instanceId)
  ).length;
  const origin = useRef<{ button: HTMLButtonElement; pageY: number } | null>(
    null
  );
  const item = selected && matches.find((echo) => echo.instanceId === selected);
  function close() {
    setSelected(undefined);
  }
  useLayoutEffect(() => {
    if (item) {
      function closeOnEscape(event: KeyboardEvent) {
        if (event.key === "Escape") {
          setSelected(undefined);
        }
      }
      document.addEventListener("keydown", closeOnEscape);
      return () => document.removeEventListener("keydown", closeOnEscape);
    }
    if (origin.current?.button.isConnected) {
      const { button, pageY } = origin.current;
      button.focus({ preventScroll: true });
      window.scrollTo(0, pageY);
      button.scrollIntoView({ block: "nearest" });
    }
    origin.current = null;
    if (selected) {
      setSelected(undefined);
    }
  }, [item, selected]);
  return (
    <PageGrid
      answer={
        item ? (
          <EchoDetail
            bundleUrl={bundleUrl}
            chance={chances.get(item.instanceId)}
            close={close}
            echoes={echoes}
            item={item}
            key={item.instanceId}
            resonators={resonators}
            sonatas={sonatas}
            updating={updating}
          />
        ) : (
          <AnswerPanel>
            <h1>Echoes</h1>
            <p role="status">
              {data.length} {data.length === 1 ? "Echo" : "Echoes"}
              {!!loading && " · Loading more Echoes…"}
            </p>
            <Legend />
          </AnswerPanel>
        )
      }
    >
      {controls}
      <div className="text-muted-foreground mb-4 grid gap-1 text-sm">
        <p className="text-foreground font-medium">
          Build chances · Echo cost limit {cost}
        </p>
        <p>
          Only Augusta, Mortefi and Verina in the default scenario. Damage
          hasn’t been checked against recorded hits.
        </p>
        {remaining > 0 && (
          <p role="status">
            {updating ? "Updating chances" : "Calculating chances"} ·{" "}
            {remaining} left.
            {!byTuning && " Scroll to check more Echoes."}
          </p>
        )}
        {matches.some(
          (echo) => chances.get(echo.instanceId) === unavailable
        ) && (
          <button
            className="text-primary min-h-11 justify-self-start underline"
            onClick={retry}
            type="button"
          >
            Retry build chances
          </button>
        )}
      </div>
      {matches.length > 0 && matches.length !== data.length && (
        <p className="mb-2 text-sm" role="status">
          {matches.length} matching {matches.length === 1 ? "Echo" : "Echoes"}
        </p>
      )}
      {matches.length ? (
        <Viewport
          bundleUrl={bundleUrl}
          byTuning={byTuning}
          chances={chances}
          echoes={echoes}
          matches={matches}
          open={(id, button) => {
            origin.current = { button, pageY: window.scrollY };
            setSelected(id);
          }}
          selected={selected}
          setVisible={setVisible}
          updating={updating}
        />
      ) : (
        <EmptyState action={clear} title="No matching Echoes">
          <p role="status">No Echo fits the current search and filters.</p>
        </EmptyState>
      )}
    </PageGrid>
  );
}
const columns = column.columns([
  column.display({ id: "icon", header: "Icon" }),
  column.accessor("echoId", { header: "Echo" }),
  column.accessor("mainStat", { header: "Main stat" }),
  column.accessor("level", { header: "Level" }),
  column.accessor("substats", { header: "Substats" }),
  column.display({ id: "chance", header: "Chance of a better build" }),
]);
function Viewport({
  chances,
  byTuning,
  updating,
  setVisible,
  matches,
  selected,
  echoes,
  bundleUrl,
  open,
}: {
  matches: EchoItem[];
  chances: Chances;
  byTuning: boolean;
  updating: boolean;
  setVisible: (ids: string[]) => void;
  selected?: string;
  echoes: typeof empty;
  bundleUrl?: string;
  open: (id: string, button: HTMLButtonElement) => void;
}) {
  const table = useTable({
    features,
    columns,
    data: matches,
    getRowId: (item) => item.instanceId,
  });
  const { rows } = table.getRowModel();
  const [focused, setFocused] = useState<string>();
  const lastIndex = useRef(0);
  const active = useMemo(
    () => (focused ? rows.findIndex((row) => row.id === focused) : -1),
    [rows, focused]
  );
  const pinned = selected ? rows.findIndex((row) => row.id === selected) : -1;
  const pending = useRef<number | null>(null);
  const rangeExtractor = useCallback(
    (range: Parameters<typeof defaultRangeExtractor>[0]) => {
      const indices = defaultRangeExtractor(range);
      // Keep the focused DOM node mounted even if a live sort moves it outside the window.
      for (const index of [active, pinned]) {
        if (index >= 0 && !indices.includes(index)) {
          indices.push(index);
          indices.sort((a, b) => a - b);
        }
      }
      return indices;
    },
    [active, pinned]
  );
  const getItemKey = useCallback(
    (index: number) => rows[index]?.id ?? index,
    [rows]
  );
  const scroll = useRef<HTMLElement>(null);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => 85,
    getItemKey,
    rangeExtractor,
    overscan: 5,
  });
  const visible = virtual.getVirtualItems();
  useLayoutEffect(() => {
    const target = document.activeElement;
    if (target !== document.body && !scroll.current?.contains(target)) {
      pending.current = null;
      if (focused) {
        setFocused(undefined);
      }
      return;
    }
    if (active >= 0) {
      if (active !== lastIndex.current) {
        pending.current = active;
      }
      lastIndex.current = active;
    }
    if (focused && active < 0) {
      const index = Math.min(lastIndex.current, rows.length - 1);
      setFocused(rows[index]?.id);
      pending.current = index;
    }
    const index = pending.current;
    if (index === null) {
      return;
    }
    if (index < 0) {
      scroll.current?.focus({ preventScroll: true });
      pending.current = null;
      return;
    }
    const node = scroll.current?.querySelector<HTMLElement>(
      `tr[data-index="${index}"] button`
    );
    if (node) {
      node.focus({ preventScroll: true });
      pending.current = null;
    }
  });
  const start = virtual.range?.startIndex ?? 0;
  const end = virtual.range?.endIndex ?? -1;
  // Sorting or filtering by chance needs every match, visible rows first.
  const visibleIds = matches
    .slice(start, end + 1)
    .concat(byTuning ? matches : [])
    .map((item) => item.instanceId)
    .join(",");
  useLayoutEffect(() => {
    setVisible(visibleIds ? visibleIds.split(",") : []);
    return () => setVisible([]);
  }, [visibleIds, setVisible]);
  const keys: Record<string, number> = {
    ArrowDown: active < 0 ? start : active + 1,
    ArrowUp: active < 0 ? start : active - 1,
    Home: 0,
    End: rows.length - 1,
  };
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: End must track the final row while its height is measured.
    <section
      aria-description="Use the up and down arrow keys to move between Echoes. Press Enter to open one."
      aria-label="Echo inventory"
      className="-mx-2.5 max-h-[max(55dvh,calc(100dvh-15rem))] overflow-auto border-t focus-visible:outline-2"
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setFocused(undefined);
        }
      }}
      onFocus={(event) => {
        if (event.target === event.currentTarget) {
          setFocused(undefined);
        }
      }}
      onKeyDown={(event) => {
        const target = keys[event.key];
        if (typeof target !== "number" || !rows.length) {
          return;
        }
        event.preventDefault();
        const index = Math.max(0, Math.min(target, rows.length - 1));
        if (active >= 0 || event.key.startsWith("Arrow")) {
          pending.current = index;
          setFocused(rows[index]?.id);
        }
        if (event.key === "End") {
          virtual.scrollToEnd();
        } else {
          virtual.scrollToIndex(index, { align: "auto" });
        }
      }}
      ref={scroll}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the virtual rows and columns.
      tabIndex={0}
    >
      <table
        aria-label="Echoes"
        aria-rowcount={rows.length + 1}
        className="w-full table-fixed text-left"
      >
        <thead className="sr-only">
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
          {visible.map(({ index, key, start: top }, position) => {
            const row = rows[index];
            if (!row) {
              return null;
            }
            const item = row.original;
            const entity = echoes.get(item.echoId);
            return (
              <Fragment key={key}>
                {(position === 0 ||
                  index - 1 !== visible[position - 1]?.index) && (
                  <tr
                    inert
                    style={{
                      height: top - (visible[position - 1]?.end ?? 0),
                    }}
                  />
                )}
                <tr
                  aria-current={row.id === selected ? true : undefined}
                  aria-rowindex={index + 2}
                  className="text-muted-foreground aria-current:bg-accent relative grid min-h-[85px] grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-x-3 border-b px-2.5 py-2 text-[0.9375rem] has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 aria-current:rounded-xl min-[701px]:grid-cols-[60px_minmax(0,1fr)_84px_64px] min-[701px]:gap-x-5"
                  data-index={index}
                  onFocus={() => setFocused(row.id)}
                  ref={virtual.measureElement}
                >
                  <td className="row-span-3 min-[701px]:row-span-2">
                    <EchoIcon bundleUrl={bundleUrl} entity={entity} />
                  </td>
                  <td className="text-foreground self-end text-[1.0625rem]">
                    <button
                      aria-describedby={`stats-${index} level-${index} rolls-${index} chance-${index}`}
                      aria-expanded={selected === row.id}
                      className="hover:text-primary text-left font-semibold after:absolute after:inset-0 focus-visible:outline-none"
                      onClick={(event) => open(row.id, event.currentTarget)}
                      tabIndex={-1}
                      type="button"
                    >
                      {entity?.names.en || `#${item.echoId}`}
                    </button>
                  </td>
                  <td className="col-start-2 self-start" id={`stats-${index}`}>
                    {item.mainStat ? stat(item.mainStat) : "Unknown"}
                  </td>
                  <td
                    className="col-start-2 text-sm before:content-['Level_'] min-[701px]:col-start-3 min-[701px]:row-start-1 min-[701px]:row-end-3 min-[701px]:text-[0.9375rem]"
                    id={`level-${index}`}
                  >
                    {item.level ?? "Unknown"}
                  </td>
                  <td
                    className="col-start-3 row-start-1 row-end-4 min-[701px]:col-start-4 min-[701px]:row-end-3"
                    id={`rolls-${index}`}
                  >
                    <span className={item.substats ? "sr-only" : "text-sm"}>
                      {substats(item.substats)}
                    </span>
                    <Bars rolls={item.substats} />
                  </td>
                  <td
                    className="col-span-full mt-1 text-sm min-[701px]:col-start-2"
                    id={`chance-${index}`}
                  >
                    {row.id === selected &&
                    item.substats?.length !== 5 &&
                    typeof chances.get(row.id) === "string" ? (
                      "Chance unavailable"
                    ) : (
                      <BuildChance
                        updating={updating}
                        value={chances.get(row.id)}
                      />
                    )}
                  </td>
                </tr>
              </Fragment>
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
  const emptyState = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);
  useLayoutEffect(() => {
    if (!results.length && hadFocus.current && emptyState.current) {
      if (document.activeElement === document.body) {
        emptyState.current.focus({ preventScroll: true });
      }
      hadFocus.current = false;
    }
  }, [results.length]);
  if (loading && !results.length) {
    return (
      <EmptyState standalone title="Loading Echoes">
        <p role="status">We’re opening your Echo list.</p>
      </EmptyState>
    );
  }
  if (!results.length && source === "local") {
    return (
      <EmptyState icon={AudioLines} standalone title="No Echoes in this import">
        Choose a backup that includes Echoes.
      </EmptyState>
    );
  }
  if (!results.length) {
    return (
      <div ref={emptyState} tabIndex={-1}>
        <EmptyState icon={AudioLines} standalone title="No synced Echoes yet">
          <p>No Echoes to show</p>
          Manage PC access on the{" "}
          <Link className="underline" href={appRoutes.devices}>
            Devices page
          </Link>
          .
        </EmptyState>
      </div>
    );
  }
  if (source === "local") {
    return <LocalInventory data={results} />;
  }
  return (
    <div
      onBlurCapture={(event) => {
        if (event.relatedTarget) {
          hadFocus.current = false;
        }
      }}
      onFocusCapture={() => {
        hadFocus.current = true;
      }}
    >
      <SyncedInventory data={results} />
    </div>
  );
}

export default function EchoBag() {
  return (
    <div className="has-[section_h1]:[&>h1]:hidden">
      <h1 className="sr-only">Echoes</h1>
      <AccountView>
        <Suspense fallback={<p role="status">Loading Echoes…</p>}>
          <NuqsAdapter>
            <EchoList />
          </NuqsAdapter>
        </Suspense>
      </AccountView>
    </div>
  );
}
