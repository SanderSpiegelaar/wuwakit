//! Checked inputs for stats, effects and search. Only requested Resonators need
//! account data. Scenario-only teammates contribute the scenario's stated buffs,
//! limited by the nodes their account record shows.
use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

use crate::{
    Fingerprint, GameDataBundle, StatRoll, ValidationCode, ValidationCode::*, ValidationError,
    WosDocument, fingerprint, validation::record_errors,
};

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd, Serialize, Deserialize, TS)]
#[serde(
    tag = "kind",
    content = "id",
    rename_all = "camelCase",
    deny_unknown_fields
)]
#[ts(export)]
pub enum SnapshotRecord {
    Resonator(u32),
    Echo(Uuid),
    Weapon(Uuid),
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct UnknownField {
    pub record: SnapshotRecord,
    pub path: String,
    pub code: ValidationCode,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SolverSnapshot {
    pub resonators: Vec<SolverResonator>,
    /// Every valid account record, also when it was not requested or is incomplete.
    pub unlocks: Vec<SolverUnlocks>,
    pub echoes: Vec<SolverEcho>,
    pub weapons: Vec<SolverWeapon>,
    pub unknown_fields: Vec<UnknownField>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SolverResonator {
    pub resonator_id: u32,
    pub level: u8,
    pub ascension: u8,
    pub resonance_chain: u8,
    pub forte: SolverForte,
    pub inherent_skills: [bool; 2],
    pub minor_nodes: [bool; 8],
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SolverUnlocks {
    pub resonator_id: u32,
    pub resonance_chain: Option<u8>,
    pub inherent_skills: Option<[bool; 2]>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct SolverForte {
    pub normal: u8,
    pub skill: u8,
    pub circuit: u8,
    pub liberation: u8,
    pub intro: u8,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "kind", content = "id", rename_all = "camelCase")]
pub enum EquipmentOwner {
    Unknown,
    Unequipped,
    Equipped(u32),
}

impl From<Option<Option<u32>>> for EquipmentOwner {
    fn from(owner: Option<Option<u32>>) -> Self {
        match owner {
            None => Self::Unknown,
            Some(None) => Self::Unequipped,
            Some(Some(id)) => Self::Equipped(id),
        }
    }
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SolverWeapon {
    pub instance_id: Uuid,
    pub weapon_id: u32,
    pub level: u8,
    pub ascension: u8,
    pub rank: u8,
    pub owner: EquipmentOwner,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SolverEcho {
    pub instance_id: Uuid,
    pub echo_id: u32,
    pub sonata_id: u16,
    pub cost: u8,
    pub rarity: u8,
    pub level: u8,
    pub main_stat: StatRoll,
    pub second_main_stat: StatRoll,
    pub substats: Vec<StatRoll>,
    pub owner: EquipmentOwner,
    /// Hash of the displayed values, which `main_stat` no longer holds.
    pub fingerprint: Fingerprint,
    /// Slot 1 is the main slot. `None` when unknown or unequipped.
    pub slot: Option<u8>,
}

fn duplicates<T: Ord + Copy>(items: impl Iterator<Item = T>) -> BTreeSet<T> {
    let mut seen = BTreeSet::new();
    items.filter(|&item| !seen.insert(item)).collect()
}

struct Fields<'a> {
    record: SnapshotRecord,
    issues: &'a mut Vec<UnknownField>,
}

impl Fields<'_> {
    fn report(&mut self, path: &str, code: ValidationCode) {
        self.issues.push(UnknownField {
            record: self.record,
            path: path.into(),
            code,
        });
    }

    fn check(&mut self, record: &impl Serialize, patch: Result<(), Vec<ValidationError>>) {
        for error in record_errors(record, self.record)
            .into_iter()
            .chain(patch.err().into_iter().flatten())
        {
            self.report(&error.path, error.code);
        }
    }

    fn need<T>(&mut self, path: &str, value: Option<T>) -> Option<T> {
        if value.is_none() {
            self.report(path, MissingField);
        }
        value
    }
}

impl SolverSnapshot {
    pub fn equipped_weapon(&self, resonator_id: u32) -> Option<&SolverWeapon> {
        self.weapons
            .iter()
            .find(|w| w.owner == EquipmentOwner::Equipped(resonator_id))
    }

    /// Pass a validated bundle. Errors on requested Resonators block the request.
    /// Gear errors travel with successful results too, so no exclusion is silent.
    pub fn build(
        account: &WosDocument,
        bundle: &GameDataBundle,
        requested: &[u32],
    ) -> Result<Self, Vec<UnknownField>> {
        let mut issues = Vec::new();
        let mut resonators = Vec::new();
        let repeated = duplicates(requested.iter().copied());
        for id in requested.iter().copied().collect::<BTreeSet<_>>() {
            let mut fields = Fields {
                record: SnapshotRecord::Resonator(id),
                issues: &mut issues,
            };
            let mut matches = account.resonators.iter().filter(|r| r.resonator_id == id);
            let state = matches.next();
            if repeated.contains(&id) || matches.next().is_some() {
                fields.report("resonatorId", DuplicateResonator);
                continue;
            }
            let Some(r) = state else {
                fields.report(
                    "resonatorId",
                    if bundle.entities.resonators.iter().any(|r| r.id == id) {
                        MissingField
                    } else {
                        UnknownPatchId
                    },
                );
                continue;
            };
            fields.check(r, r.validate_against_patch(bundle));
            let f = r.forte.as_ref();
            let (
                Some(level),
                Some(ascension),
                Some(resonance_chain),
                Some(inherent_skills),
                Some(minor_nodes),
                Some(normal),
                Some(skill),
                Some(circuit),
                Some(liberation),
                Some(intro),
            ) = (
                fields.need("level", r.level),
                fields.need("ascension", r.ascension),
                fields.need("resonanceChain", r.resonance_chain),
                fields.need("inherentSkills", r.inherent_skills),
                fields.need("minorNodes", r.minor_nodes),
                fields.need("forte.normal", f.and_then(|v| v.normal)),
                fields.need("forte.skill", f.and_then(|v| v.skill)),
                fields.need("forte.circuit", f.and_then(|v| v.circuit)),
                fields.need("forte.liberation", f.and_then(|v| v.liberation)),
                fields.need("forte.intro", f.and_then(|v| v.intro)),
            )
            else {
                continue;
            };
            resonators.push(SolverResonator {
                resonator_id: id,
                level,
                ascension,
                resonance_chain,
                inherent_skills,
                minor_nodes,
                forte: SolverForte {
                    normal,
                    skill,
                    circuit,
                    liberation,
                    intro,
                },
            });
        }
        let blocked = !issues.is_empty();
        let repeated = duplicates(account.resonators.iter().map(|r| r.resonator_id));
        let mut unlocks: Vec<_> = account
            .resonators
            .iter()
            .filter(|r| {
                !repeated.contains(&r.resonator_id)
                    && record_errors(r, SnapshotRecord::Resonator(r.resonator_id)).is_empty()
                    && r.validate_against_patch(bundle).is_ok()
            })
            .map(|r| SolverUnlocks {
                resonator_id: r.resonator_id,
                resonance_chain: r.resonance_chain,
                inherent_skills: r.inherent_skills,
            })
            .collect();
        unlocks.sort_by_key(|u| u.resonator_id);
        let ids = duplicates(
            account
                .echoes
                .iter()
                .map(|e| e.instance_id)
                .chain(account.weapons.iter().map(|w| w.instance_id)),
        );
        let owners = duplicates(
            account
                .weapons
                .iter()
                .filter_map(|w| w.equipped_by.flatten()),
        );
        let slots = duplicates(
            account
                .echoes
                .iter()
                .filter_map(|e| e.equipped_by.flatten().zip(e.equipped_slot)),
        );
        let mut weapons = Vec::new();
        for w in &account.weapons {
            let start = issues.len();
            let mut fields = Fields {
                record: SnapshotRecord::Weapon(w.instance_id),
                issues: &mut issues,
            };
            if ids.contains(&w.instance_id) {
                fields.report("instanceId", DuplicateInstanceId);
                continue;
            }
            if w.equipped_by
                .flatten()
                .is_some_and(|id| owners.contains(&id))
            {
                fields.report("equippedBy", DuplicateWeaponOwner);
            }
            fields.check(w, w.validate_against_patch(bundle));
            let (Some(level), Some(ascension), Some(rank)) = (
                fields.need("level", w.level),
                fields.need("ascension", w.ascension),
                fields.need("rank", w.rank),
            ) else {
                continue;
            };
            if issues.len() == start {
                weapons.push(SolverWeapon {
                    instance_id: w.instance_id,
                    weapon_id: w.weapon_id,
                    level,
                    ascension,
                    rank,
                    owner: w.equipped_by.into(),
                });
            }
        }
        let mut echoes = Vec::new();
        for e in &account.echoes {
            let start = issues.len();
            let mut fields = Fields {
                record: SnapshotRecord::Echo(e.instance_id),
                issues: &mut issues,
            };
            if ids.contains(&e.instance_id) {
                fields.report("instanceId", DuplicateInstanceId);
                continue;
            }
            if e.equipped_by
                .flatten()
                .zip(e.equipped_slot)
                .is_some_and(|key| slots.contains(&key))
            {
                fields.report("equippedSlot", DuplicateEchoSlot);
            }
            fields.check(e, e.validate_against_patch(bundle));
            let (
                Some(sonata_id),
                Some(cost),
                Some(rarity),
                Some(level),
                Some(main),
                Some(substats),
            ) = (
                fields.need("sonataId", e.sonata_id),
                fields.need("cost", e.cost),
                fields.need("rarity", e.rarity),
                fields.need("level", e.level),
                fields.need("mainStat", e.main_stat),
                fields.need("substats", e.substats.as_ref()),
            )
            else {
                continue;
            };
            if fields.issues.len() != start {
                continue;
            }
            let Some((main_stat, second_main_stat)) = bundle
                .echo_tables
                .main_stats
                .iter()
                .find(|row| row.cost == cost && row.rarity_stars == rarity && row.level == level)
                .and_then(|row| {
                    row.variable
                        .iter()
                        .find(|v| v.key == main.key)
                        .map(|&v| (v, row.fixed))
                })
            else {
                fields.report("mainStat", MissingPatchData);
                continue;
            };
            let Some(fingerprint) = fields.need("fingerprint", fingerprint(e)) else {
                continue;
            };
            let mut substats = substats.clone();
            substats.sort_by_key(|s| s.key as u8);
            echoes.push(SolverEcho {
                fingerprint,
                instance_id: e.instance_id,
                echo_id: e.echo_id,
                sonata_id,
                cost,
                rarity,
                level,
                main_stat,
                second_main_stat,
                substats,
                owner: e.equipped_by.into(),
                slot: e.equipped_slot,
            });
        }
        issues.sort_by(|a, b| (a.record, &a.path).cmp(&(b.record, &b.path)));
        issues.dedup();
        if blocked {
            return Err(issues);
        }
        weapons.sort_by_key(|w| w.instance_id);
        echoes.sort_by_key(|e| e.instance_id);
        Ok(Self {
            resonators,
            unlocks,
            echoes,
            weapons,
            unknown_fields: issues,
        })
    }
}
