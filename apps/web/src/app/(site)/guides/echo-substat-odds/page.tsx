import { odds } from "@/app/routes";
import { DataTable } from "../../components";
import { CalculatorLink, EchoHero } from "../../echo";
import { Facts, productMetadata } from "../../product";
import { chance, names, tiers } from "../data";
import "./odds.css";
export const metadata = productMetadata(
  odds.path,
  "Wuthering Waves Echo Substat Odds and Values",
  "Every 5-star Echo substat value in Wuthering Waves with its published chance, how the odds change with each slot, and what is unknown for 4-star Echoes."
);

function OddsTable({
  stats,
  mobile = false,
}: {
  stats: string[];
  mobile?: boolean;
}) {
  const [first] = stats;
  if (!first) {
    throw new Error("Missing substats");
  }
  const cols = tiers(first);
  const rows = stats.map((key) => ({
    key,
    values: tiers(key).map((v) => v.label),
  }));
  return (
    <div className={mobile ? "odds-mobile" : "odds-desktop"}>
      <DataTable label={stats.map((key) => names[key]).join(", ")}>
        <thead>
          <tr>
            <th scope="col">Chance</th>
            {mobile
              ? stats.map((key) => (
                  <th key={key} scope="col">
                    {names[key]}
                  </th>
                ))
              : cols.map(({ label, weight }) => (
                  <th key={label} scope="col">
                    <span
                      className="odds-column"
                      style={{ height: `calc(${weight} * 15rem)` }}
                    />
                    {chance.format(weight)}
                  </th>
                ))}
          </tr>
        </thead>
        <tbody>
          {mobile
            ? cols.map(({ label, weight }, i) => (
                <tr key={label}>
                  <th scope="row">
                    {chance.format(weight)}
                    <meter aria-label={label} value={weight} />
                  </th>
                  {rows.map((row) => (
                    <td key={row.key}>{row.values[i]}</td>
                  ))}
                </tr>
              ))
            : rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row">{names[row.key]}</th>
                  {row.values.map((value) => (
                    <td key={value}>{value}</td>
                  ))}
                </tr>
              ))}
        </tbody>
      </DataTable>
    </div>
  );
}
function Group({ title, groups }: { title: string; groups: string[][] }) {
  return (
    <div>
      <h3>{title}</h3>
      <OddsTable stats={groups.flat()} />
      {groups.map((stats) => (
        <OddsTable key={stats[0]} mobile stats={stats} />
      ))}
    </div>
  );
}
export default function Odds() {
  return (
    <>
      <EchoHero art="sentry" page={odds}>
        On an empty 5-star Echo, each of the 13 substats has the same chance: 1
        in 13, or 7.7%. The value then has its own chance. The highest Crit.
        Rate, 10.5%, comes up in 3% of Crit. Rate rolls.
      </EchoHero>
      <div className="site-width echo-body odds-guide">
        <section>
          <h2>Every 5-star substat value and its chance</h2>
          <p>
            The tables show the chance of each value after the game has picked
            that substat. Chances are rounded to two decimals.
          </p>
          <Group
            groups={[["crit_rate", "crit_dmg"]]}
            title="Crit. Rate and Crit. DMG"
          />
          <Group
            groups={[
              ["hp_flat", "hp_pct", "atk_pct"],
              ["def_pct", "energy_regen", "skill_dmg"],
              ["basic_dmg", "heavy_dmg", "liberation_dmg"],
            ]}
            title="HP, percentages and DMG bonuses"
          />
          <div className="echo-grid">
            <Group groups={[["atk_flat"]]} title="Flat ATK" />
            <Group groups={[["def_flat"]]} title="Flat DEF" />
          </div>
          <p>
            HP, ATK and DEF each appear as a flat number and as a percentage.
            They are separate substats, so one Echo can have both.
          </p>
        </section>
        <section className="echo-grid">
          <div>
            <h2>The odds change with every slot</h2>
            <p>
              An Echo cannot have the same substat twice. Each tune removes one
              substat from the list, and the rest stay equally likely.
            </p>
          </div>
          <Facts
            columns={["Slot", "Substats left", "Chance of each one"]}
            label="Chances by slot"
            rows={[
              [
                "1",
                <span className="pool-size" key="13">
                  <span style={{ width: "13ch" }} />
                  13
                </span>,
                "7.7%",
              ],
              [
                "2",
                <span className="pool-size" key="12">
                  <span style={{ width: "12ch" }} />
                  12
                </span>,
                "8.3%",
              ],
              [
                "3",
                <span className="pool-size" key="11">
                  <span style={{ width: "11ch" }} />
                  11
                </span>,
                "9.1%",
              ],
              [
                "4",
                <span className="pool-size" key="10">
                  <span style={{ width: "10ch" }} />
                  10
                </span>,
                "10%",
              ],
              [
                "5",
                <span className="pool-size" key="9">
                  <span style={{ width: "9ch" }} />9
                </span>,
                "11.1%",
              ],
            ]}
          />
          <p>
            <strong>Example.</strong> Your Echo has four substats and none is
            Crit. Rate. The last slot gives Crit. Rate with a chance of 1 in 9,
            or 11.1%. A Crit. Rate roll is 8.1% or higher in 30% of cases. The
            chance of such a roll in the last slot is 11.1% × 30% = 3.3%.
          </p>
          <div>
            <p>Over all five slots of an empty Echo:</p>
            <Facts
              columns={["Result", "Chance"]}
              label="Five slots"
              rows={[
                [
                  "Crit. Rate",
                  <span className="five-chance" key="38.5">
                    <meter aria-hidden max={100} value={38.5} />
                    38.5%
                  </span>,
                ],
                [
                  "Crit. Rate or Crit. DMG, or both",
                  <span className="five-chance" key="64.1">
                    <meter aria-hidden max={100} value={64.1} />
                    64.1%
                  </span>,
                ],
                [
                  "Both Crit. Rate and Crit. DMG",
                  <span className="five-chance" key="12.8">
                    <meter aria-hidden max={100} value={12.8} />
                    12.8%
                  </span>,
                ],
              ]}
            />
            <p>
              To check an Echo that already has substats, use the calculator.
            </p>
            <CalculatorLink />
          </div>
        </section>
        <section className="echo-grid echo-rule">
          <div>
            <h2>What we do not know</h2>
            <p>
              <strong>4-star and 3-star Echoes.</strong> We found no published
              chances for them. The notice names only the Premium Tuner, which
              is for 5-star Echoes, so do not use these tables for other
              rarities.
            </p>
            <p>
              <strong>2-star Echoes.</strong> They have no substat slots.
            </p>
          </div>
          <div>
            <h2>Source</h2>
            <p>
              Kuro Games publishes the values and chances in its{" "}
              <a href="https://wutheringwaves.kurogames.com/p/language_ko/product_info.html">
                Korean product notice
              </a>
              , section 2 (5). We read it on December 26, 2026. The{" "}
              <a href="https://sdk-prod-cdn-aws.kurogame-service.com/pro/agreement/common/language_ko/product_info.pdf">
                PDF in the notice
              </a>{" "}
              was last changed on July 13, 2026. We translated the substat
              names. Our game data is from patch 4.0.
            </p>
          </div>
        </section>
      </div>
    </>
  );
}
