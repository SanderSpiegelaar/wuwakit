"use client";

import {
  DndContext,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import {
  AnswerPanel,
  DetailRow,
  PageGrid,
} from "@workspace/ui/components/page-grid";
import { Select } from "@workspace/ui/components/select";
import { ChevronDown, GripVertical } from "lucide-react";
import { parseAsString, useQueryStates } from "nuqs";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import type { ReactNode } from "react";
import { Suspense, use, useRef, useState } from "react";
import { AccountView, useAccount } from "@/account";
import { iconUrl } from "@/app/(app)/echoes/display";
import { GameIcon } from "@/app/(app)/game-icon";
import type { Patch } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { useBundle } from "@/game-data/use-bundle";
import type { Stage } from "./cycles";
import { StageDetails, useStages } from "./cycles";
import type { Squad } from "./plan";
import { emptySquad, readPlan, serialize } from "./plan";
import { TeamGear } from "./team-gear";

const query = { squads: parseAsString, server: parseAsString };
const destination = (index: number) =>
  index < 0 ? "Unassigned" : `Squad ${index + 1}`;

function Group({
  index,
  children,
  full,
}: {
  index: number;
  children: ReactNode;
  full?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: index, disabled: full });
  return (
    <fieldset
      className={
        isOver
          ? "outline-primary min-w-0 rounded-lg outline-2 outline-offset-4"
          : "min-w-0"
      }
      ref={setNodeRef}
    >
      <legend className="display-heading mb-2 text-[1.375rem]">
        {destination(index)}
      </legend>
      {children}
    </fieldset>
  );
}

function Member({
  id,
  name,
  icon,
  index,
  squads,
  move,
  selectRef,
}: {
  id: number;
  name: string;
  icon?: string;
  index: number;
  squads: Squad[];
  move: (id: number, to: number) => void;
  selectRef: (node: HTMLSelectElement | null) => void;
}) {
  const { setNodeRef, listeners, transform } = useDraggable({ id });
  return (
    <div className="flex min-h-14 items-center gap-2 border-b">
      <span
        ref={setNodeRef}
        {...listeners}
        className="bg-tile text-muted-foreground outline-foreground/10 flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg outline-1 -outline-offset-1 select-none active:cursor-grabbing"
        data-drag={name}
        style={
          transform
            ? {
                transform: `translate(${transform.x}px,${transform.y}px)`,
                position: "relative",
                zIndex: 1,
              }
            : undefined
        }
      >
        <GameIcon
          className="pointer-events-none rounded-lg"
          fallback={<GripVertical aria-hidden />}
          size={44}
          src={icon}
        />
      </span>
      <span className="min-w-0 font-medium">{name}</span>
      <label className="text-muted-foreground hover:text-primary relative ml-auto flex min-h-11 shrink-0 items-center gap-1 rounded-md px-2 text-sm focus-within:outline-2">
        Move to <ChevronDown aria-hidden className="size-4" />
        <select
          aria-label={`Move ${name} to`}
          className="absolute inset-0 size-full opacity-0"
          onChange={(event) => move(id, Number(event.target.value))}
          ref={selectRef}
          value={index}
        >
          <option value={-1}>Unassigned</option>
          {squads.map((squad, i) => (
            <option
              disabled={i !== index && squad.members.length === 3}
              key={destination(i)}
              value={i}
            >
              {destination(i)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function Board({
  patch,
  bundle,
  owned,
  icons,
  serverPicker,
  stages,
  raw,
  pending,
  failed,
  save,
}: {
  patch: Patch;
  bundle: NonNullable<ReturnType<typeof useBundle>>;
  owned: Map<number, string>;
  icons: Map<number, string | undefined>;
  serverPicker: ReactNode;
  stages: Map<string, Stage>;
  raw: string | null;
  pending: boolean;
  failed: boolean;
  save: (next: Squad[]) => void;
}) {
  const [filter, setFilter] = useState("");
  const focus = useRef<{ id: number; to: number } | null>(null);
  const { squads, ignored } = readPlan(
    raw,
    owned,
    pending || failed ? undefined : stages
  );
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );
  function move(id: number, to: number) {
    if (squads[to]?.members.length === 3 || squads[to]?.members.includes(id)) {
      return;
    }
    save(
      squads.map((squad, i) => ({
        ...squad,
        members:
          i === to
            ? [...squad.members, id]
            : squad.members.filter((current) => current !== id),
      }))
    );
  }
  function change(index: number, fields: Partial<Squad>) {
    save(
      squads.map((squad, i) => (i === index ? { ...squad, ...fields } : squad))
    );
  }
  function member(id: number, index: number) {
    return (
      <Member
        icon={icons.get(id)}
        id={id}
        index={index}
        key={id}
        move={(selected, to) => {
          focus.current = { id: selected, to };
          if (to < 0) {
            setFilter("");
          }
          move(selected, to);
        }}
        name={owned.get(id) ?? `#${id}`}
        selectRef={(node) => {
          if (node && focus.current?.id === id && focus.current.to === index) {
            focus.current = null;
            node.focus();
          }
        }}
        squads={squads}
      />
    );
  }
  const unassigned = Array.from(owned.keys()).filter(
    (id) => !squads.some((s) => s.members.includes(id))
  );
  const matches = unassigned.filter((id) =>
    owned.get(id)?.toLowerCase().includes(filter.trim().toLowerCase())
  );
  return (
    <DndContext
      collisionDetection={pointerWithin}
      onDragEnd={({ active, over }) => {
        if (over) {
          move(Number(active.id), Number(over.id));
        }
      }}
      sensors={sensors}
    >
      <PageGrid
        answer={
          <AnswerPanel
            aria-label="Squad planner"
            className="gap-5 [@media(min-width:1101px)_and_(min-height:820px)]:static"
          >
            <div>
              <h2 className="mb-3">Plan your squads</h2>
              <p className="text-muted-foreground">
                Drag an icon or use Move to. Share the page link to share your
                plan.
              </p>
            </div>
            {!pending && !!ignored && (
              <p role="alert">
                Ignored invalid, duplicate, unowned or inactive entries in the
                link.
              </p>
            )}
            {squads.map((squad, index) => {
              const stage = stages.get(squad.stage);
              return (
                <Group
                  full={squad.members.length === 3}
                  index={index}
                  key={destination(index)}
                >
                  {squad.members.length ? (
                    squad.members.map((id) => member(id, index))
                  ) : (
                    <p className="border-input text-muted-foreground flex min-h-14 items-center rounded-lg border border-dashed px-3">
                      No members yet
                    </p>
                  )}
                  <DetailRow
                    title="Stage and priority"
                    value={`${stage?.label ?? (squad.stage ? "Stage unavailable" : "No stage")} · ${squad.weight}×`}
                  >
                    <div className="text-foreground grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
                      <label>
                        Stage
                        <Select
                          className="px-3 pr-9"
                          onChange={(event) =>
                            change(index, { stage: event.target.value })
                          }
                          value={squad.stage}
                        >
                          <option value="">No stage</option>
                          {!!squad.stage && !stage && (
                            <option value={squad.stage}>
                              Stage unavailable
                            </option>
                          )}
                          {Array.from(stages, ([id, item]) => (
                            <option key={id} value={id}>
                              {item.label}
                            </option>
                          ))}
                        </Select>
                      </label>{" "}
                      <label>
                        Priority
                        <Select
                          onChange={(event) =>
                            change(index, {
                              weight: Number(event.target.value),
                            })
                          }
                          value={squad.weight}
                        >
                          <option value="1">1×</option>
                          <option value="2">2×</option>
                          <option value="3">3×</option>
                        </Select>
                      </label>
                    </div>
                  </DetailRow>
                  {!!stage && <StageDetails stage={stage} />}
                </Group>
              );
            })}
            <Button
              onClick={() =>
                save(
                  squads.length === 2
                    ? [...squads, emptySquad()]
                    : squads.slice(0, 2)
                )
              }
              size="sm"
              variant="outline"
            >
              {squads.length === 2 ? "Add third squad" : "Remove third squad"}
            </Button>
          </AnswerPanel>
        }
      >
        <div className="flex flex-col">
          <TeamGear
            bundle={bundle}
            patch={patch}
            squads={squads}
            stages={stages}
          />
          <div
            className={
              squads.some((s) => s.members.length === 3)
                ? "mb-5"
                : "order-first mb-5"
            }
          >
            <h2 className="mb-4 min-[701px]:mb-7">Resonators</h2>
            {owned.size > 9 && (
              <Input
                aria-label="Find a Resonator"
                className="mb-5"
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Find a Resonator"
                type="search"
                value={filter}
              />
            )}
            <Group index={-1}>
              {matches.map((id) => member(id, -1))}
              {!!owned.size && !matches.length && (
                <p className="text-muted-foreground py-4">
                  {unassigned.length
                    ? "No matching Resonators."
                    : "All Resonators are in squads."}
                </p>
              )}
            </Group>
          </div>
        </div>
        {!!pending && <p role="status">Loading stages…</p>}
        {!!failed && (
          <p role="alert">
            Could not load stages. You can still plan your squads.
          </p>
        )}
        {!(pending || failed || stages.size) && (
          <p>No active cycle. You can plan without a stage.</p>
        )}
        {serverPicker}
      </PageGrid>
    </DndContext>
  );
}

function Planner({ patch }: { patch: Patch }) {
  const { loading, records, source } = useAccount();
  const bundle = useBundle(patch);
  const [params, update] = useQueryStates(query);
  const servers = bundle?.convene.servers ?? [];
  const server =
    servers.find((s) => s.serverId === params.server) ?? servers[0];
  const offset = (server?.utcOffsetMinutes ?? 0) * 60_000;
  const {
    stages,
    bundleUrl,
    failed,
    loading: pending,
  } = useStages(offset, patch.hash);
  if (bundle === null) {
    return <p role="alert">Game data unavailable. Reload to try again.</p>;
  }
  if (!bundle) {
    return <p role="status">Loading squads…</p>;
  }
  const icons = new Map<number, string | undefined>();
  const owned = new Map<number, string>();
  for (const { id, entity } of bundle.entities.resonators) {
    if (records.resonators.some((r) => r.resonatorId === id)) {
      if (source === "synced") {
        icons.set(id, iconUrl(bundleUrl, entity.assetKeys[0]));
      }
      owned.set(id, entity.names.en || `#${id}`);
    }
  }
  return (
    <>
      {!!loading && <p role="status">Loading squads…</p>}
      {!(loading || owned.size) && <p>No owned Resonators found.</p>}
      {params.server !== null && params.server !== server?.serverId && (
        <p role="alert">Ignored unknown server.</p>
      )}
      <Board
        bundle={bundle}
        failed={failed}
        icons={icons}
        owned={owned}
        patch={patch}
        pending={pending}
        raw={params.squads}
        save={(next) =>
          void update({ squads: serialize(next), server: server?.serverId })
        }
        serverPicker={
          <DetailRow title="Game server" value={server?.region}>
            <Select
              aria-label="Game server"
              onChange={(event) => void update({ server: event.target.value })}
              value={server?.serverId ?? ""}
            >
              {servers.map((s) => (
                <option key={s.serverId} value={s.serverId}>
                  {s.region}
                </option>
              ))}
            </Select>
          </DetailRow>
        }
        stages={stages}
      />
    </>
  );
}

export default function SquadsPage() {
  const patch = use(ActivePatch);
  return (
    <>
      <h1 className="sr-only">Endgame squads</h1>
      <AccountView>
        <Suspense>
          <NuqsAdapter>
            {!!patch && <Planner key={patch.hash} patch={patch} />}
          </NuqsAdapter>
        </Suspense>
      </AccountView>
    </>
  );
}
