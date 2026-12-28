//! Patch checks follow structural validation. Unknown observations need no defaults.
//! MissingPatchData means the bundle lacks a required table or row. Callers can
//! retry with fuller data without labelling the observation as an illegal roll.
//! Without a rarity, one rarity must allow the level and all stats together. Without a level
//! only the main stat key is checked. Fixed stats are never recorded.
//! Progression tables define the legal range. An interior gap is missing data.

use crate::{
    EchoItem, GameDataBundle, MaterialBalance, ResonatorState, StatKey, ValidationCode,
    ValidationCode::*,
    ValidationError, WeaponItem,
    bundle::{echo_tables::EchoTables, entities::Forte},
    fingerprint::tenths,
    validation::echo_limits,
};

type Check = Result<(), Vec<ValidationError>>;

#[derive(Default)]
struct Errors(Vec<ValidationError>);

impl Errors {
    fn add(&mut self, path: &str, code: ValidationCode, message: &str) {
        self.0.push(ValidationError {
            code,
            path: path.into(),
            message: message.into(),
        });
    }

    fn unknown(&mut self, path: &str) {
        self.add(path, UnknownPatchId, "ID absent from this patch");
    }

    fn missing(&mut self, path: &str) {
        self.add(
            path,
            MissingPatchData,
            "No matching table or row in this patch",
        );
    }

    fn finish(self) -> Check {
        if self.0.is_empty() {
            Ok(())
        } else {
            Err(self.0)
        }
    }

    fn owner(&mut self, owner: Option<Option<u32>>, bundle: &GameDataBundle) {
        if let Some(Some(id)) = owner
            && !bundle.entities.resonators.iter().any(|r| r.id == id)
        {
            self.unknown("equippedBy");
        }
    }

    fn progression(
        &mut self,
        level: Option<u8>,
        ascension: Option<u8>,
        mut rows: impl Iterator<Item = (u8, u8)> + Clone,
    ) {
        if rows.clone().next().is_none() {
            if level.is_some() {
                self.missing("level");
            }
            if ascension.is_some() {
                self.missing("ascension");
            }
            return;
        }
        let valid_level = level.is_none_or(|l| rows.clone().any(|(n, _)| n == l));
        if let Some(l) = level
            && !valid_level
        {
            if rows.clone().all(|(n, _)| n > l) || rows.clone().all(|(n, _)| n < l) {
                self.add("level", InvalidLevel, "Level outside the progression table");
            } else {
                self.missing("level");
            }
        }
        if let Some(a) = ascension
            && !rows.any(|(n, stage)| stage == a && (!valid_level || level.is_none_or(|l| l == n)))
        {
            self.add(
                "ascension",
                InvalidAscension,
                "Ascension unavailable at this level",
            );
        }
    }
}

// Records may carry the float noise that the structural validator accepts.
pub(crate) fn shows(key: StatKey, exact: f64, observed: f64) -> bool {
    tenths(displayed(key, exact)) == tenths(observed)
}

fn displayed(key: StatKey, exact: f64) -> f64 {
    let scale = match key {
        StatKey::HpFlat | StatKey::AtkFlat | StatKey::DefFlat => 1.0,
        _ => 10.0,
    };
    // Allow one ULP of arithmetic noise at a display boundary, only on the table side.
    (exact.next_up() * scale).floor() / scale
}

impl EchoItem {
    pub fn validate_against_patch(&self, bundle: &GameDataBundle) -> Check {
        let mut errors = Errors::default();
        let catalog = &bundle.entities;
        let echo = catalog.echoes.iter().find(|e| e.id == self.echo_id);
        if let Some(e) = echo {
            if self.cost.is_some_and(|c| c != e.cost) {
                errors.add("cost", InvalidCost, "Cost differs from the catalog");
            }
        } else {
            errors.unknown("echoId");
        }
        if let Some(id) = self.sonata_id {
            if !catalog.sonatas.iter().any(|s| s.id == id) {
                errors.unknown("sonataId");
            } else if echo.is_some_and(|e| !e.sonata_ids.contains(&id)) {
                errors.add(
                    "sonataId",
                    InvalidSonata,
                    "Sonata unavailable for this Echo",
                );
            }
        }
        errors.owner(self.equipped_by, bundle);
        let cost = echo.map(|e| e.cost).or(self.cost);
        let level = self.level.unwrap_or(0);
        let rolls = self.substats.as_ref().map_or(0, Vec::len);
        // The highest rarity explains a failure best when several fail equally.
        let closest = (2..=5)
            .rev()
            .filter(|&r| self.rarity.is_none_or(|known| known == r))
            .filter(|&r| {
                echo_limits(r).is_some_and(|(cap, slots)| level <= cap && rolls <= slots.into())
            })
            .map(|r| self.stat_errors(r, cost, &bundle.echo_tables).0)
            .min_by_key(Vec::len);
        errors.0.extend(closest.into_iter().flatten());
        errors.finish()
    }

    fn stat_errors(&self, rarity: u8, cost: Option<u8>, tables: &EchoTables) -> Errors {
        let mut errors = Errors::default();
        if let (Some(cost), Some(main)) = (cost, self.main_stat) {
            let mut rows = tables.main_stats.iter().filter(|row| {
                row.cost == cost
                    && row.rarity_stars == rarity
                    && self.level.is_none_or(|level| row.level == level)
            });
            if rows.clone().next().is_none() {
                errors.missing("mainStat");
            } else if let Some(roll) =
                rows.find_map(|row| row.variable.iter().find(|roll| roll.key == main.key))
            {
                if self.level.is_some() && !shows(main.key, roll.value, main.value) {
                    errors.add(
                        "mainStat.value",
                        InvalidStatValue,
                        "Wrong main stat value for this level",
                    );
                }
            } else {
                errors.add(
                    "mainStat.key",
                    InvalidMainStat,
                    "Unavailable variable main stat",
                );
            }
        }
        for (i, roll) in self.substats.iter().flatten().enumerate() {
            let path = format!("substats[{i}].value");
            match tables
                .substats
                .iter()
                .find(|t| t.rarity_stars == rarity && t.key == roll.key)
            {
                None => errors.missing(&path),
                Some(t) if !t.values.iter().any(|&v| shows(roll.key, v, roll.value)) => {
                    errors.add(&path, InvalidStatValue, "Value absent from legal tiers")
                }
                Some(_) => (),
            }
        }
        errors
    }
}

impl WeaponItem {
    pub fn validate_against_patch(&self, bundle: &GameDataBundle) -> Check {
        let mut errors = Errors::default();
        errors.owner(self.equipped_by, bundle);
        if let Some(w) = bundle
            .entities
            .weapons
            .iter()
            .find(|w| w.id == self.weapon_id)
        {
            errors.progression(
                self.level,
                self.ascension,
                w.levels.iter().map(|l| (l.level, l.ascension)),
            );
            if let Some(Some(id)) = self.equipped_by
                && bundle
                    .entities
                    .resonators
                    .iter()
                    .any(|r| r.id == id && r.weapon_type != w.weapon_type)
            {
                errors.add(
                    "equippedBy",
                    WrongWeaponType,
                    "This Resonator cannot equip this weapon type",
                );
            }
        } else {
            errors.unknown("weaponId");
        }
        errors.finish()
    }
}

impl ResonatorState {
    pub fn validate_against_patch(&self, bundle: &GameDataBundle) -> Check {
        let mut errors = Errors::default();
        let Some(r) = bundle
            .entities
            .resonators
            .iter()
            .find(|r| r.id == self.resonator_id)
        else {
            errors.unknown("resonatorId");
            return errors.finish();
        };
        errors.progression(
            self.level,
            self.ascension,
            r.levels.iter().map(|l| (l.level, l.ascension)),
        );
        if let Some(f) = &self.forte {
            for (key, path, level) in [
                (Forte::Normal, "forte.normal", f.normal),
                (Forte::Skill, "forte.skill", f.skill),
                (Forte::Circuit, "forte.circuit", f.circuit),
                (Forte::Liberation, "forte.liberation", f.liberation),
                (Forte::Intro, "forte.intro", f.intro),
            ] {
                let Some(level) = level else { continue };
                let mut hits = r.hits.iter().filter(|hit| hit.forte == Some(key));
                if hits.clone().next().is_none() {
                    errors.missing(path);
                } else if level == 0 || hits.any(|hit| usize::from(level) > hit.levels.len()) {
                    errors.add(path, InvalidLevel, "Forte level outside hit scaling table");
                }
            }
        }
        errors.finish()
    }
}

impl MaterialBalance {
    pub fn validate_against_patch(&self, bundle: &GameDataBundle) -> Check {
        let mut errors = Errors::default();
        if !bundle
            .entities
            .items
            .iter()
            .any(|item| item.id == self.item_id)
        {
            errors.unknown("itemId");
        }
        errors.finish()
    }
}
