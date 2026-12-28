"use client";
import { ChevronDown, Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { example, percent } from "@/workers/tuning-example";
import { useTuning } from "@/workers/use-tuning";
import { DataTable, Tag } from "../../components";
import { RollStrip } from "../../sample";

type Request = typeof example;
type Stat = Request["current"][number];
const options: [Stat, string][] = [
  ["crit_rate", "Crit. Rate"],
  ["crit_dmg", "Crit. DMG"],
  ["hp_flat", "HP"],
  ["hp_pct", "HP%"],
  ["atk_flat", "ATK"],
  ["atk_pct", "ATK%"],
  ["def_flat", "DEF"],
  ["def_pct", "DEF%"],
  ["energy_regen", "Energy Regen"],
  ["skill_dmg", "Resonance Skill DMG Bonus"],
  ["basic_dmg", "Basic Attack DMG Bonus"],
  ["heavy_dmg", "Heavy Attack DMG Bonus"],
  ["liberation_dmg", "Resonance Liberation DMG Bonus"],
];
const levels = [5, 10, 15, 20, 25];
const values = ["8.6%", "9.2%", "7.9%"];
const integer = new Intl.NumberFormat("en-US");
function Level({
  level,
  onChange,
}: {
  level: number;
  onChange: (level: number) => void;
}) {
  return (
    <div className="echo-level">
      <div>
        <label htmlFor="echo-level">Echo level</label>
        <button
          aria-label="Decrease level"
          disabled={!level}
          onClick={() => onChange(level - 1)}
          type="button"
        >
          <Minus size={16} />
        </button>
        <output>+{level}</output>
        <button
          aria-label="Increase level"
          disabled={level === 25}
          onClick={() => onChange(level + 1)}
          type="button"
        >
          <Plus size={16} />
        </button>
      </div>
      <input
        id="echo-level"
        max={25}
        min={0}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        type="range"
        value={level}
      />
      <div aria-hidden>
        {[0, ...levels].map((n) => (
          <span key={n}>+{n}</span>
        ))}
      </div>
    </div>
  );
}
function costText(n: number | null) {
  return n === null ? "Unknown" : integer.format(n);
}
function chance(n: number) {
  return n ? percent.format(n) : "Not possible";
}
function Results({
  answer,
  heading,
  retry,
}: {
  answer: ReturnType<typeof useTuning>["answer"];
  heading: string;
  retry: () => void;
}) {
  if (!answer || answer === "loading") {
    return <p>Calculating…</p>;
  }
  if (answer === "failed") {
    return (
      <>
        <p>Game data could not load. Check your connection.</p>
        <button onClick={retry} type="button">
          Try again
        </button>
      </>
    );
  }
  if ("message" in answer) {
    return <p>Check your Echo and wanted substats.</p>;
  }
  const plans = [answer.odds.nextTune, answer.odds.allRemaining];
  return (
    <>
      <DataTable label="Tuning chances and costs">
        <thead>
          <tr>
            <th scope="col">{heading}</th>
            <th scope="col">Next tune</th>
            <th scope="col">All remaining slots</th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ["At least one of them", "atLeastOne"],
              ["All of them", "all"],
              ["Tuners", "tuners"],
              ["Echo EXP", "estimatedExp"],
              ["Shell Credits", "estimatedShellCredits"],
            ] as const
          ).map(([label, key]) => (
            <tr key={key}>
              <th scope="row">
                {label}
                <br />
                <Tag
                  tone={key.startsWith("estimated") ? "Estimate" : "Exact"}
                />
              </th>
              {plans.map((plan) => (
                <td key={plan === plans[0] ? "next" : "full"}>
                  {key === "all" || key === "atLeastOne"
                    ? chance(plan[key])
                    : costText(plan[key])}
                  {key === "atLeastOne" && (
                    <meter aria-label={label} value={plan.atLeastOne} />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </DataTable>
      <p>
        Echo EXP and the Shell Credits for levels are estimates. The calculator
        assumes that your Echo has no EXP toward its next level yet. If it has
        some, you need less.
      </p>
    </>
  );
}
export function Calculator() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [input, setInput] = useState<Request | undefined>(undefined);
  const { answer, busy } = useTuning(input);
  const heading = input ? "Result" : "Example";
  const announcement =
    answer && typeof answer === "object" && "odds" in answer
      ? `At least one wanted substat: ${percent.format(answer.odds.nextTune.atLeastOne)} next tune, ${percent.format(answer.odds.allRemaining.atLeastOne)} across all remaining slots.`
      : answer === "failed" && "Game data could not load.";
  const live = busy ? "Calculating…" : announcement;
  const { current, wanted, level } = input ?? example;
  function error(field: string) {
    return answer &&
      typeof answer === "object" &&
      "path" in answer &&
      answer.path === field ? (
      <p role="alert">{answer.message}</p>
    ) : null;
  }
  function changeSlot(index: number, value: Stat | "") {
    const next = current.slice();
    if (value) {
      next[index] = value;
    } else {
      next.splice(index, 1);
    }
    setInput({ level, wanted, current: next });
  }
  return (
    <section className="tune-board">
      {answer && typeof answer === "object" && "odds" in answer && (
        <div aria-busy={busy} className="tune-summary">
          <strong>{busy ? "Calculating…" : "At least one of them"}</strong>
          <span>
            Next tune
            <strong>{percent.format(answer.odds.nextTune.atLeastOne)}</strong>
          </span>
          <span>
            All remaining
            <strong>
              {percent.format(answer.odds.allRemaining.atLeastOne)}
            </strong>
          </span>
        </div>
      )}
      <fieldset className="tune-input" disabled={!ready}>
        <legend className="sr-only">Your 5-star Echo</legend>
        <Level
          level={level}
          onChange={(n) => setInput({ level: n, current, wanted })}
        />
        {error("level")}
        <fieldset>
          <legend>Substats on this Echo</legend>
          {!input && <RollStrip />}
          <div className="tune-slots">
            {levels.map((unlock, i) => (
              <label key={unlock}>
                <span>Slot {i + 1}</span>
                <span className="slot-name">
                  {options.find(([key]) => key === current[i])?.[1] ??
                    (level < unlock ? "Opens at" : "Open")}
                </span>
                <ChevronDown aria-hidden size={16} />
                <select
                  aria-label={`Slot ${i + 1}`}
                  disabled={
                    !current[i] && (level < unlock || i > current.length)
                  }
                  onChange={(event) =>
                    changeSlot(i, event.target.value as Stat | "")
                  }
                  value={current[i] ?? ""}
                >
                  <option value="">
                    {level < unlock && current[i] ? "Clear" : "Open"}
                  </option>
                  {options.map(([key, label]) => (
                    <option disabled={level < unlock} key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <strong>
                  {input ? null : values[i]}
                  {!current[i] && level < unlock ? `+${unlock}` : null}
                </strong>
              </label>
            ))}
          </div>
          {error("current")}
          <p>
            A slot opens every 5 levels. Choose the substats in order. Their
            values do not affect your chance.
          </p>
        </fieldset>
        <fieldset>
          <legend>Substats you want</legend>
          <div className="tune-wants">
            {options.map(([key, label]) => (
              <button
                aria-pressed={wanted.includes(key)}
                key={key}
                onClick={() =>
                  setInput({
                    level,
                    current,
                    wanted: wanted.includes(key)
                      ? wanted.filter((x) => x !== key)
                      : [...wanted, key],
                  })
                }
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
          {error("wanted")}
        </fieldset>
      </fieldset>
      <div aria-busy={busy} className="tune-answer">
        <span aria-atomic="true" aria-live="polite" className="sr-only">
          {live}
        </span>
        <Results
          answer={answer}
          heading={busy ? "Calculating…" : heading}
          retry={() => setInput({ current, wanted, level })}
        />
      </div>
    </section>
  );
}
