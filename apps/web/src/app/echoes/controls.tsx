import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { useQueryStates } from "nuqs";
import { useMemo } from "react";
import type { EchoItem } from "../../../../../packages/shared-types/src/generated/EchoItem";
import type { catalog } from "./display";
import { filters, selectEchoes, stats, validSearch } from "./filters";

const levels = Array.from({ length: 26 }, (_, level) => level);
type Names = ReturnType<typeof catalog>;
function options(ids: Set<number>, names: Names) {
  return [...ids]
    .sort((a, b) => a - b)
    .map((id) => (
      <option key={id} value={id}>
        {names.get(id)?.names.en || `#${id}`}
      </option>
    ));
}
export function useBag(
  data: EchoItem[],
  echoes: Names,
  sonatas: Names,
  resonators: Names
) {
  const [values, set] = useQueryStates(filters);
  const matches = useMemo(
    () => selectEchoes(data, values, echoes),
    [data, values, echoes]
  );
  const choices = useMemo(() => {
    const sets = new Set<number>();
    const owners = new Set<number>();
    for (const item of data) {
      if (item.sonataId !== undefined) {
        sets.add(item.sonataId);
      }
      if (typeof item.equippedBy === "number") {
        owners.add(item.equippedBy);
      }
    }
    if (values.sonata) {
      sets.add(Number(values.sonata));
    }
    if (values.owner && values.owner !== "none") {
      owners.add(Number(values.owner));
    }
    return {
      sonata: options(sets, sonatas),
      owner: options(owners, resonators),
    };
  }, [data, sonatas, resonators, values.sonata, values.owner]);
  function select(
    key: "main" | "sub" | "level" | "sonata" | "owner" | "sort",
    label: string,
    children: React.ReactNode
  ) {
    return (
      <label className="grid gap-1">
        {label}
        <select
          className="bg-background h-9 min-w-0 rounded-md border px-2"
          onChange={(event) => set({ [key]: event.target.value || null })}
          value={values[key] ?? ""}
        >
          <option value="">{key === "sort" ? "Original order" : "Any"}</option>
          {children}
        </select>
      </label>
    );
  }
  const rolls = Object.entries(stats).map(([key, label]) => (
    <option key={key} value={key}>
      {label}
    </option>
  ));
  const controls = (
    <div className="mb-3 grid grid-cols-2 items-end gap-3 text-sm sm:grid-cols-3 lg:grid-cols-5">
      <label className="col-span-2 grid gap-1">
        Search Echoes
        <Input
          maxLength={80}
          onChange={(event) => {
            const q = event.target.value;
            if (validSearch(q)) {
              set({ q });
            }
          }}
          placeholder="Echo name or catalog number"
          type="search"
          value={values.q}
        />
      </label>
      {select("sonata", "Sonata", choices.sonata)}
      {select("main", "Main stat", rolls)}
      {select("sub", "Substat", rolls)}
      {select(
        "level",
        "Level",
        levels.map((level) => <option key={level}>{level}</option>)
      )}
      {select(
        "owner",
        "Owner",
        <>
          <option value="none">Unequipped</option>
          {choices.owner}
        </>
      )}
      {select(
        "sort",
        "Sort by",
        <>
          <option value="highest">Highest level</option>
          <option value="lowest">Lowest level</option>
          <option value="name">Echo name</option>
        </>
      )}
      <label className="flex min-h-9 items-center gap-2">
        <input
          checked={!!values.unknown}
          onChange={(event) =>
            set({ unknown: event.target.checked ? "yes" : null })
          }
          type="checkbox"
        />
        Has unknown fields
      </label>
      <Button onClick={() => set(null)} variant="outline">
        Clear filters
      </Button>
    </div>
  );
  return { matches, controls };
}
