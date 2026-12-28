import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Select } from "@workspace/ui/components/select";
import { useMutation } from "convex/react";
import { useId, useState } from "react";
import { api } from "../../../../../../../convex/_generated/api";
import type { GameDataBundle } from "../../../../../../../packages/shared-types/src/generated/GameDataBundle";
import type { MaterialBalance } from "../../../../../../../packages/shared-types/src/generated/MaterialBalance";

const digits = /^\d+$/u;
export function quantity(text: string, min: number, max: number) {
  const value = Number(text);
  return digits.test(text) && value >= min && value <= max ? value : undefined;
}

export function Amount({
  label,
  value,
  onChange,
  min,
  max,
  optional = false,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  min: number;
  max: number;
  optional?: boolean;
}) {
  const id = useId();
  const invalid =
    !(optional && !value) && quantity(value, min, max) === undefined;
  return (
    <div className="min-w-0">
      <label className="block text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      <Input
        aria-describedby={invalid ? `${id}-error` : undefined}
        aria-invalid={invalid}
        className="mt-2"
        id={id}
        inputMode="numeric"
        onChange={(e) => onChange(e.target.value)}
        placeholder={optional ? "Unknown" : undefined}
        value={value}
      />
      {!!invalid && (
        <p
          className="text-destructive mt-1 text-sm wrap-anywhere"
          id={`${id}-error`}
          role="alert"
        >
          Enter a whole number from {min} to {max.toLocaleString("en-US")}.
        </p>
      )}
    </div>
  );
}

function EditBalance({ itemId, saved }: { itemId: number; saved?: number }) {
  const save = useMutation(api.account.setMaterial);
  const [text, setText] = useState(saved?.toString() ?? "");
  const [status, setStatus] = useState<"saving" | "error">();
  const value = quantity(text, 0, Number.MAX_SAFE_INTEGER);
  function submit(next: number | null) {
    setStatus("saving");
    save({ itemId, quantity: next }).then(
      () => setStatus(undefined),
      () => setStatus("error")
    );
  }
  return (
    <form
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (value !== undefined && status !== "saving") {
          submit(value);
        }
      }}
    >
      <fieldset disabled={status === "saving"}>
        <Amount
          label="Quantity on hand"
          max={Number.MAX_SAFE_INTEGER}
          min={0}
          onChange={setText}
          optional
          value={text}
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button
            disabled={value === undefined || value === saved}
            type="submit"
          >
            Save
          </Button>
          <Button
            disabled={saved === undefined}
            onClick={() => submit(null)}
            type="button"
            variant="outline"
          >
            Clear
          </Button>
          <span className="text-sm" role="status">
            {status === "saving" ? "Saving…" : `Saved · ${saved ?? "Unknown"}`}
          </span>
        </div>
      </fieldset>
      {status === "error" && (
        <p role="alert">
          Couldn’t save this balance. Check your connection and try again.
        </p>
      )}
    </form>
  );
}

export function Balances({
  bundle,
  balances,
}: {
  bundle: GameDataBundle;
  balances: MaterialBalance[];
}) {
  const { items } = bundle.entities;
  const [id, setId] = useState(
    () => items.find((i) => i.id === 2)?.id ?? items[0]?.id
  );
  const stock = new Map(balances.map((b) => [b.itemId, b.quantity]));
  const saved = id === undefined ? undefined : stock.get(id);
  return (
    <div className="mt-4">
      <label className="block text-sm font-medium">
        Material
        <Select
          className="mt-2"
          onChange={(e) => setId(Number(e.target.value))}
          value={id}
        >
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.entity.names.en ?? i.entity.slug}
              {stock.has(i.id) ? ` · ${stock.get(i.id)}` : ""}
            </option>
          ))}
        </Select>
      </label>
      {id !== undefined && (
        <EditBalance
          itemId={id}
          key={JSON.stringify([id, saved])}
          saved={saved}
        />
      )}
    </div>
  );
}
