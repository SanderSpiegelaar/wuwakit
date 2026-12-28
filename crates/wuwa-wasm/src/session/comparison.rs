use super::*;
use wuwakit_schema::{ResonatorDamage, SkillDamage, StatKey::*};
use wuwakit_solver::search::{BuildSheet, compare};

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Sheet {
    hp: f64,
    atk: f64,
    def: f64,
    energy_regen: f64,
    crit_rate: f64,
    crit_dmg: f64,
    score: f64,
    er_shortfall: bool,
    crit_shortfall: bool,
    skills: Vec<SkillDamage>,
    resonators: Vec<ResonatorDamage>,
}

fn sheet(build: BuildSheet) -> Sheet {
    Sheet {
        hp: build.stats[HpFlat],
        atk: build.stats[AtkFlat],
        def: build.stats[DefFlat],
        energy_regen: build.stats[EnergyRegen],
        crit_rate: build.stats[CritRate],
        crit_dmg: build.stats[CritDmg],
        score: build.score,
        er_shortfall: build.er_shortfall,
        crit_shortfall: build.crit_shortfall,
        skills: build.skills,
        resonators: build.resonators,
    }
}

#[derive(serde::Serialize)]
struct Comparison {
    current: Option<Sheet>,
    proposed: Sheet,
    missing: Vec<u32>,
    gaps: Vec<wuwakit_schema::UnknownField>,
}

#[wasm_bindgen]
impl Session {
    /// Resolve a search winner against the same snapshot before the next worker job.
    pub fn comparison(&self, json: &str, winner: &str) -> Result<JsValue, JsValue> {
        let (account, snapshot) = self.loaded.clone().ok_or_else(no_job)?;
        let input = Inputs {
            bundle: self.bundle.clone(),
            snapshot,
            account,
            request: decode(json)?,
        };
        let Plan::Search(id, search, _) = input.prepare()? else {
            return Err(error(InvalidField, "request", "Expected a search"));
        };
        let loadout: Loadout = decode(winner)?;
        if loadout.resonator_id != id {
            return Err(error(InvalidField, "loadout", "Wrong Resonator"));
        }
        let info = compare(
            &input.bundle,
            &input.snapshot,
            &search,
            input.build(&loadout)?,
        )
        .map_err(score)?;
        output(&Comparison {
            current: info.current.map(sheet),
            proposed: sheet(info.proposed),
            missing: info.missing_teammates,
            gaps: info.unknown_fields,
        })
    }
}
