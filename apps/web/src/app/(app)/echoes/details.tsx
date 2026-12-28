import { Button } from "@workspace/ui/components/button";
import { AnswerPanel, DetailRow } from "@workspace/ui/components/page-grid";
import { AudioLines } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import type { EchoItem } from "../../../../../../packages/shared-types/src/generated/EchoItem";
import { GameIcon } from "../game-icon";
import type { Chance } from "./build-chance";
import { BuildChance } from "./build-chance";
import type { catalog } from "./display";
import { flag, iconUrl, owner, stat, statParts, substats } from "./display";
import { EchoTuning } from "./tuning";

type Names = ReturnType<typeof catalog>;

export function EchoIcon({
  entity,
  bundleUrl,
  large = false,
}: {
  entity: ReturnType<Names["get"]>;
  bundleUrl?: string;
  large?: boolean;
}) {
  const src = iconUrl(bundleUrl, entity?.assetKeys?.[0]);
  return (
    <span
      className={`bg-tile grid shrink-0 place-items-center overflow-hidden rounded-[10px] outline -outline-offset-1 outline-white/10 ${large ? "size-20" : "size-12 min-[701px]:size-15"}`}
    >
      <GameIcon
        fallback={<AudioLines aria-hidden className="text-mark" />}
        src={src}
      />
    </span>
  );
}

export function Bars({ rolls }: { rolls: EchoItem["substats"] }) {
  return (
    <span className="flex items-center justify-end gap-1.5">
      {rolls?.map(({ key }) => (
        <span
          aria-hidden
          className={`h-6 w-[7px] ${key === "crit_rate" || key === "crit_dmg" ? "bg-primary rounded-[1px]" : "bg-mark rounded-full"}`}
          key={key}
        />
      ))}
    </span>
  );
}

export function Legend() {
  return (
    <div className="mt-7">
      <DetailRow title="What the bars mean">
        Each bar is one revealed substat. Square amber bars show Crit. Rate or
        Crit. DMG. Rounded bars show other stats.
      </DetailRow>
    </div>
  );
}

export function EchoDetail({
  chance,
  updating,
  item,
  echoes,
  sonatas,
  resonators,
  bundleUrl,
  close,
}: {
  item: EchoItem;
  chance?: Chance;
  updating: boolean;
  echoes: Names;
  sonatas: Names;
  resonators: Names;
  bundleUrl?: string;
  close: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest("section")?.scrollIntoView({ block: "nearest" });
  }, []);
  const entity = echoes.get(item.echoId);
  const sonata = item.sonataId;
  return (
    <AnswerPanel>
      <Button
        className="-mt-3 mb-3 self-start px-0"
        onClick={close}
        size="sm"
        variant="link"
      >
        Back to Echoes
      </Button>
      <div className="mb-5 flex items-center gap-4">
        <EchoIcon bundleUrl={bundleUrl} entity={entity} large />
        <h1
          className="text-[1.625rem] min-[701px]:text-[2rem]"
          ref={heading}
          tabIndex={-1}
        >
          {entity?.names.en || `#${item.echoId}`}
        </h1>
      </div>
      <p>
        Level {item.level ?? "Unknown"} ·{" "}
        {item.mainStat ? stat(item.mainStat) : "Main stat · Unknown"}
      </p>
      <p className="text-muted-foreground mt-1 text-[0.9375rem]">
        Cost {item.cost ?? "Unknown"} · Sonata{" "}
        {sonata === undefined
          ? "Unknown"
          : sonatas.get(sonata)?.names.en || `#${sonata}`}{" "}
        ·{" "}
        {item.equippedBy === null
          ? "Not equipped"
          : `Owner ${owner(item.equippedBy, resonators)}`}
      </p>
      <div className="mt-7 grid gap-4">
        {item.substats?.length ? (
          item.substats.map((roll) => {
            const [name, value] = statParts(roll);
            return (
              <p className="flex items-center gap-3" key={roll.key}>
                <Bars rolls={[roll]} />
                <span>{name}</span> <strong className="ml-auto">{value}</strong>
              </p>
            );
          })
        ) : (
          <p>Substats · {substats(item.substats)}</p>
        )}
      </div>
      <div className="mt-7">
        {item.rarity === 5 &&
          item.level !== undefined &&
          item.substats &&
          item.substats.length < 5 && (
            <div className="text-muted-foreground mb-5 text-sm" role="status">
              <BuildChance updating={updating} value={chance} />
            </div>
          )}
        <EchoTuning item={item} />
        <DetailRow title="Echo details">
          <p>Catalog number · #{item.echoId}</p>
          <p>Rarity · {item.rarity ?? "Unknown"}</p>
          {item.equippedBy !== null && (
            <p>Equipped slot · {item.equippedSlot ?? "Unknown"}</p>
          )}
          <p>Locked · {flag(item.locked)}</p>
          <p>Discarded · {flag(item.discarded)}</p>
        </DetailRow>
      </div>
    </AnswerPanel>
  );
}
