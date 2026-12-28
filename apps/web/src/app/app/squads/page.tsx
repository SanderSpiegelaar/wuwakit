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
import { parseAsString, useQueryStates } from "nuqs";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import type { ReactNode } from "react";
import { Suspense, use } from "react";
import { AccountView, useAccount } from "@/account";
import type { Patch } from "@/game-data/cache";
import { ActivePatch } from "@/game-data/status";
import { useBundle } from "@/game-data/use-bundle";
import type { Stage } from "./cycles";
import { StageDetails, useStages } from "./cycles";
import type { Squad } from "./plan";
import { emptySquad, readPlan, serialize } from "./plan";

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
    <fieldset className={isOver ? "outline" : "border"} ref={setNodeRef}>
      <legend>{destination(index)}</legend>
      {children}
    </fieldset>
  );
}

function Member({
  id,
  name,
  index,
  squads,
  move,
}: {
  id: number;
  name: string;
  index: number;
  squads: Squad[];
  move: (id: number, to: number) => void;
}) {
  const { setNodeRef, listeners, transform } = useDraggable({ id });
  return (
    <div>
      <span
        ref={setNodeRef}
        {...listeners}
        className="inline-block cursor-grab touch-none select-none"
        style={
          transform
            ? { transform: `translate(${transform.x}px,${transform.y}px)` }
            : undefined
        }
      >
        {name}
      </span>{" "}
      <label>
        Move to
        <select
          aria-label={`Move ${name} to`}
          onChange={(event) => move(id, Number(event.target.value))}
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
  owned,
  stages,
  raw,
  pending,
  save,
}: {
  owned: Map<number, string>;
  stages: Map<string, Stage>;
  raw: string | null;
  pending: boolean;
  save: (next: Squad[]) => void;
}) {
  const { squads, ignored } = readPlan(raw, owned, stages);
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
        id={id}
        index={index}
        key={id}
        move={move}
        name={owned.get(id) ?? `#${id}`}
        squads={squads}
      />
    );
  }
  return (
    <>
      {!pending && !!ignored && (
        <p role="alert">
          Ignored invalid, duplicate, unowned or inactive entries in the link.
        </p>
      )}
      {!(pending || stages.size) && (
        <p>No active cycle. You can plan without a stage.</p>
      )}
      <p>
        Drag a name or use Move to. Share this page’s URL to share the plan.
      </p>
      <DndContext
        collisionDetection={pointerWithin}
        onDragEnd={({ active, over }) => {
          if (over) {
            move(Number(active.id), Number(over.id));
          }
        }}
        sensors={sensors}
      >
        {squads.map((squad, index) => {
          const stage = stages.get(squad.stage);
          return (
            <Group
              full={squad.members.length === 3}
              index={index}
              key={destination(index)}
            >
              <label>
                Stage
                <select
                  className="max-w-full"
                  onChange={(event) =>
                    change(index, { stage: event.target.value })
                  }
                  value={squad.stage}
                >
                  <option value="">No stage</option>
                  {Array.from(stages, ([id, item]) => (
                    <option key={id} value={id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>{" "}
              <label>
                Priority
                <select
                  onChange={(event) =>
                    change(index, { weight: Number(event.target.value) })
                  }
                  value={squad.weight}
                >
                  <option value="1">1×</option>
                  <option value="2">2×</option>
                  <option value="3">3×</option>
                </select>
              </label>
              {stage && <StageDetails stage={stage} />}
              {squad.members.map((id) => member(id, index))}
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
        >
          {squads.length === 2 ? "Add third squad" : "Remove third squad"}
        </Button>
        <Group index={-1}>
          {Array.from(owned.keys())
            .filter((id) => !squads.some((s) => s.members.includes(id)))
            .map((id) => member(id, -1))}
        </Group>
      </DndContext>
    </>
  );
}

function Planner({ patch }: { patch: Patch }) {
  const { loading, records } = useAccount();
  const bundle = useBundle(patch);
  const [params, update] = useQueryStates(query);
  const servers = bundle?.convene.servers ?? [];
  const server =
    servers.find((s) => s.serverId === params.server) ?? servers[0];
  const offset = (server?.utcOffsetMinutes ?? 0) * 60_000;
  const { stages, loading: pending } = useStages(offset);
  if (bundle === null) {
    return <p role="alert">Game data unavailable. Reload to try again.</p>;
  }
  if (!bundle || loading) {
    return <p role="status">Loading squads…</p>;
  }
  const owned = new Map<number, string>();
  for (const { id, entity } of bundle.entities.resonators) {
    if (records.resonators.some((r) => r.resonatorId === id)) {
      owned.set(id, entity.names.en || `#${id}`);
    }
  }
  return (
    <>
      {!owned.size && <p>No owned Resonators found.</p>}
      {params.server !== null && params.server !== server?.serverId && (
        <p role="alert">Ignored unknown server.</p>
      )}
      <label>
        Game server
        <select
          onChange={(event) => void update({ server: event.target.value })}
          value={server?.serverId ?? ""}
        >
          {servers.map((s) => (
            <option key={s.serverId} value={s.serverId}>
              {s.region}
            </option>
          ))}
        </select>
      </label>
      {!!pending && <p role="status">Loading stages…</p>}
      <Board
        owned={owned}
        pending={pending}
        raw={params.squads}
        save={(next) =>
          void update({ squads: serialize(next), server: server?.serverId })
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
      <h1>Endgame squads</h1>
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
