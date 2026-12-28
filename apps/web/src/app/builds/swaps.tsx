import {
  ArrowRight,
  ChevronDown,
  CircleHelp,
  Gem,
  Sword,
  UserRound,
} from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { useAccount } from "@/account";
import type { EchoItem } from "../../../../../packages/shared-types/src/generated/EchoItem";
import type { Entity } from "../../../../../packages/shared-types/src/generated/Entity";
import type { GameDataBundle } from "../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { Loadout } from "../../../../../packages/shared-types/src/generated/Loadout";
import type { WeaponItem } from "../../../../../packages/shared-types/src/generated/WeaponItem";
import { iconUrl, stat, substats } from "../echoes/display";

export function resonatorName(bundle: GameDataBundle, id: number) {
  return (
    bundle.entities.resonators.find((r) => r.id === id)?.entity.names.en ||
    `#${id}`
  );
}

export function Picture({
  bundleUrl,
  entity,
  portrait,
  old,
  weapon,
  unknown,
}: {
  bundleUrl?: string;
  entity?: Entity;
  portrait?: boolean;
  old?: boolean;
  weapon?: boolean;
  unknown?: boolean;
}) {
  const src = iconUrl(bundleUrl, entity?.assetKeys[0]);
  const [failed, setFailed] = useState<string>();
  let Icon = unknown ? CircleHelp : Gem;
  if (weapon) {
    Icon = Sword;
  }
  if (portrait) {
    Icon = UserRound;
  }
  let size = "size-10 min-[361px]:size-[52px] min-[701px]:size-20";
  if (old) {
    size =
      "size-[26px] opacity-65 grayscale min-[361px]:size-8 min-[701px]:size-12";
  }
  if (portrait) {
    size = "size-[38px] rounded-full";
  }
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center overflow-hidden outline -outline-offset-1 outline-current/10 ${portrait ? "" : "bg-tile rounded-[10px]"} ${size}`}
    >
      {src && failed !== src ? (
        <Image
          alt=""
          className="size-full object-cover"
          height={80}
          onError={() => setFailed(src)}
          src={src}
          unoptimized
          width={80}
        />
      ) : (
        <Icon className="size-1/2" />
      )}
    </span>
  );
}

type Item = EchoItem | WeaponItem;
interface Change {
  after?: Item;
  before?: Item;
  label: string;
  note: string;
}
function entityFor(bundle: GameDataBundle, item?: Item) {
  if (!item) {
    return;
  }
  return "echoId" in item
    ? bundle.entities.echoes.find((e) => e.id === item.echoId)?.entity
    : bundle.entities.weapons.find((w) => w.id === item.weaponId)?.entity;
}
function itemName(bundle: GameDataBundle, item: Item) {
  return (
    entityFor(bundle, item)?.names.en ||
    `#${"echoId" in item ? item.echoId : item.weaponId}`
  );
}
function details(bundle: GameDataBundle, item: Item) {
  const level = `${itemName(bundle, item)} · Lv. ${item.level ?? "?"}`;
  if ("weaponId" in item) {
    return `${level} · Rank ${item.rank ?? "?"}`;
  }
  return `${level} · ${item.mainStat ? stat(item.mainStat) : "Main stat unknown"} · Substats: ${substats(item.substats)}`;
}

function echoChanges(
  equipped: EchoItem[],
  echoes: EchoItem[],
  ids: Loadout["echoInstanceIds"],
  uncertain: boolean
) {
  const changes: Change[] = [];
  const main = equipped.find((e) => e.equippedSlot === 1);
  const next = echoes.find((e) => e.instanceId === ids[0]);
  const outgoing = equipped.filter(
    (e) => e !== main && !ids.includes(e.instanceId)
  );
  const incoming = echoes.filter(
    (e) =>
      e !== next &&
      ids.includes(e.instanceId) &&
      !equipped.some((old) => old.instanceId === e.instanceId)
  );
  if (main?.instanceId !== next?.instanceId) {
    let note = uncertain ? "Current main Echo unknown." : "Main slot empty.";
    if (main) {
      note = ids.includes(main.instanceId)
        ? "Keep the old main Echo in another slot."
        : "";
    }
    changes.push({
      label: "Main Echo",
      before: main,
      after: next,
      note,
    });
  }
  // Secondary slots have no fixed pairing. Only name a replacement when it is unique.
  const pair = incoming.length === 1 && outgoing.length === 1;
  const empty = uncertain ? "Current Echo unknown." : "Use an empty slot.";
  const note = outgoing.length
    ? "No fixed pairing. See the Echoes to remove below."
    : empty;
  for (const item of incoming) {
    changes.push({
      label: "Echo",
      before: pair ? outgoing[0] : undefined,
      after: item,
      note: pair ? "" : note,
    });
  }
  if (!pair) {
    for (const item of outgoing) {
      changes.push({
        label: "Remove Echo",
        before: item,
        note: "Leave this Echo out of the new build.",
      });
    }
  }
  return changes;
}

function wearer(bundle: GameDataBundle, item: Item, id: number) {
  if (item.equippedBy === undefined) {
    return "Wearer unknown.";
  }
  if (item.equippedBy === null) {
    return "Not equipped.";
  }
  if (item.equippedBy === id) {
    return "Already equipped on this Resonator.";
  }
  return `Take this copy from ${resonatorName(bundle, item.equippedBy)}. Their build will change.`;
}

export function Swaps({
  bundle,
  bundleUrl,
  loadout,
}: {
  bundle: GameDataBundle;
  bundleUrl?: string;
  loadout: Loadout;
}) {
  const { records } = useAccount();
  const id = loadout.resonatorId;
  const equipped = records.echoes.filter((e) => e.equippedBy === id);
  const uncertain =
    equipped.some((e) => e.equippedSlot === undefined) ||
    records.echoes.some((e) => e.equippedBy === undefined);
  const changes = echoChanges(
    equipped,
    records.echoes,
    loadout.echoInstanceIds,
    uncertain
  );
  const before = records.weapons.find((w) => w.equippedBy === id);
  const after = records.weapons.find(
    (w) => w.instanceId === loadout.weaponInstanceId
  );
  const weapon = before?.instanceId !== loadout.weaponInstanceId;
  const count = Math.max(
    changes.filter((c) => c.after).length,
    changes.filter((c) => c.before).length
  );
  const title: string[] = [];
  if (count) {
    title.push(`${count} ${count === 1 ? "Echo" : "Echoes"}`);
  }
  if (weapon) {
    title.push("weapon");
    const note = records.weapons.some((w) => w.equippedBy === undefined)
      ? "Current weapon unknown."
      : "No weapon equipped.";
    changes.unshift({
      label: "Weapon",
      before,
      after,
      note: before ? "" : note,
    });
  }
  if (!changes.length) {
    return (
      <h2>
        {uncertain ? "Check your equipped Echoes" : "Keep your current build"}
      </h2>
    );
  }
  return (
    <>
      <h2>Change {title.join(" and ")}</h2>
      <ul className="mt-4 divide-y">
        {changes.map(({ label, before: old, after: item, note }) => {
          const name = item
            ? itemName(bundle, item)
            : `Remove ${old ? itemName(bundle, old) : label}`;
          const isWeapon = label === "Weapon";
          return (
            <li key={label + (item ?? old)?.instanceId}>
              <details className="group">
                <summary className="flex list-none items-center gap-1.5 py-4 min-[361px]:gap-2 min-[701px]:gap-4">
                  <Picture
                    bundleUrl={bundleUrl}
                    entity={entityFor(bundle, old)}
                    old
                    unknown={!old}
                    weapon={isWeapon && !!old}
                  />
                  <ArrowRight
                    aria-hidden
                    className="text-input size-4 shrink-0 min-[701px]:size-5"
                  />
                  <Picture
                    bundleUrl={bundleUrl}
                    entity={entityFor(bundle, item)}
                    unknown={!item}
                    weapon={isWeapon && !!item}
                  />
                  <span className="min-w-0 flex-1">
                    <strong className="text-[1.0625rem] min-[701px]:text-xl">
                      {name}
                    </strong>
                    <span className="text-muted-foreground mt-1 block text-sm min-[701px]:text-base">
                      {label === "Main Echo" && "Main Echo. "}
                      {note || (old && `Replaces ${itemName(bundle, old)}.`)}{" "}
                      {!!item && wearer(bundle, item, id)}
                    </span>
                  </span>
                  <ChevronDown
                    aria-hidden
                    className="text-input size-4 shrink-0 group-open:rotate-180 min-[701px]:size-5"
                  />
                </summary>
                <div className="text-muted-foreground pb-4">
                  {!!old && <p>Now · {details(bundle, old)}</p>}
                  {!!item && <p>New · {details(bundle, item)}</p>}
                  <label className="text-foreground flex min-h-11 cursor-pointer items-center gap-3">
                    <input
                      autoComplete="off"
                      className="accent-primary size-5"
                      type="checkbox"
                    />
                    Mark done on this page
                    <span className="sr-only">{name}</span>
                  </label>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </>
  );
}
