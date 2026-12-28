//! Merge one reading into a caller-selected ID. Persist the returned records together.
//! A fresh instance ID requires a catalog ID in the reading.

use crate::{
    EchoItem, ForteLevels, GameDataBundle, ResonatorState, SnapshotRecord, StatRoll,
    ValidationCode, ValidationError, WeaponItem, account::observed, fingerprint,
    validation::record_errors,
};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

macro_rules! observation {
    ($name:ident { $($field:ident: $ty:ty),+ $(,)? }) => {
        #[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, TS)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        #[ts(export, optional_fields)]
        pub struct $name {
            $(
                #[serde(default, deserialize_with = "observed", skip_serializing_if = "Option::is_none")]
                pub $field: Option<$ty>,
            )+
        }
    };
}

observation!(EchoObservation {
    echo_id: u32,
    sonata_id: u16,
    cost: u8,
    rarity: u8,
    level: u8,
    main_stat: StatRoll,
    substats: Vec<StatRoll>,
    equipped_by: Option<u32>,
    equipped_slot: u8,
    locked: bool,
    discarded: bool,
});

observation!(WeaponObservation {
    weapon_id: u32,
    level: u8,
    ascension: u8,
    rank: u8,
    equipped_by: Option<u32>,
});

observation!(ResonatorObservation {
    resonator_id: u32,
    level: u8,
    ascension: u8,
    resonance_chain: u8,
    forte: ForteLevels,
    inherent_skills: [bool; 2],
    minor_nodes: [bool; 8],
});

impl EchoItem {
    pub fn observation(&self) -> EchoObservation {
        EchoObservation {
            echo_id: Some(self.echo_id),
            sonata_id: self.sonata_id,
            cost: self.cost,
            rarity: self.rarity,
            level: self.level,
            main_stat: self.main_stat,
            substats: self.substats.clone(),
            equipped_by: self.equipped_by,
            equipped_slot: self.equipped_slot,
            locked: self.locked,
            discarded: self.discarded,
        }
    }

    pub fn into_observation(mut self) -> EchoObservation {
        let substats = self.substats.take();
        EchoObservation {
            substats,
            ..self.observation()
        }
    }
}

impl WeaponItem {
    pub fn observation(&self) -> WeaponObservation {
        WeaponObservation {
            weapon_id: Some(self.weapon_id),
            level: self.level,
            ascension: self.ascension,
            rank: self.rank,
            equipped_by: self.equipped_by,
        }
    }
}

type Changes<T> = Result<Vec<T>, Vec<ValidationError>>;

fn catalog_id(
    path: &str,
    stored: Option<u32>,
    read: Option<u32>,
) -> Result<u32, Vec<ValidationError>> {
    match (stored, read) {
        (Some(a), Some(b)) if a != b => Err(vec![ValidationError {
            code: ValidationCode::InvalidField,
            path: path.into(),
            message: "Reading does not match the target record".into(),
        }]),
        (Some(id), _) | (_, Some(id)) => Ok(id),
        (None, None) => Err(vec![ValidationError {
            code: ValidationCode::MissingField,
            path: path.into(),
            message: "New item requires a catalog ID".into(),
        }]),
    }
}

fn validate(record: &impl Serialize, kind: SnapshotRecord) -> Result<(), Vec<ValidationError>> {
    let errors = record_errors(record, kind);
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

impl EchoObservation {
    /// Substats, when present, are the complete visible list for this item.
    pub fn merge(self, id: Uuid, echoes: &[EchoItem], patch: &GameDataBundle) -> Changes<EchoItem> {
        let old = echoes.iter().find(|e| e.instance_id == id);
        let owner = self.equipped_by.or_else(|| old?.equipped_by);
        let mut item = EchoItem {
            instance_id: id,
            echo_id: catalog_id("echoId", old.map(|e| e.echo_id), self.echo_id)?,
            sonata_id: self.sonata_id.or_else(|| old?.sonata_id),
            cost: self.cost.or_else(|| old?.cost),
            rarity: self.rarity.or_else(|| old?.rarity),
            level: self.level.or_else(|| old?.level),
            main_stat: self.main_stat.or_else(|| old?.main_stat),
            substats: self.substats.or_else(|| old?.substats.clone()),
            equipped_by: owner,
            equipped_slot: self
                .equipped_slot
                .or_else(|| old.filter(|e| e.equipped_by == owner)?.equipped_slot),
            locked: self.locked.or_else(|| old?.locked),
            discarded: self.discarded.or_else(|| old?.discarded),
            fingerprint: None,
        };
        item.fingerprint = fingerprint(&item);
        validate(&item, SnapshotRecord::Echo(id))?;
        item.validate_against_patch(patch)?;

        let mut changes = Vec::new();
        if let Some(slot) = item.equipped_slot {
            for other in echoes.iter().filter(|e| {
                e.instance_id != id && e.equipped_by == owner && e.equipped_slot == Some(slot)
            }) {
                let mut displaced = other.clone();
                displaced.equipped_by = None;
                displaced.equipped_slot = None;
                displaced.fingerprint = fingerprint(&displaced);
                validate(&displaced, SnapshotRecord::Echo(other.instance_id))?;
                displaced.validate_against_patch(patch)?;
                changes.push(displaced);
            }
        }
        if old != Some(&item) {
            changes.push(item);
        }
        Ok(changes)
    }
}

impl WeaponObservation {
    pub fn merge(
        self,
        id: Uuid,
        weapons: &[WeaponItem],
        patch: &GameDataBundle,
    ) -> Changes<WeaponItem> {
        let old = weapons.iter().find(|w| w.instance_id == id);
        let item = WeaponItem {
            instance_id: id,
            weapon_id: catalog_id("weaponId", old.map(|w| w.weapon_id), self.weapon_id)?,
            level: self.level.or_else(|| old?.level),
            ascension: self.ascension.or_else(|| old?.ascension),
            rank: self.rank.or_else(|| old?.rank),
            equipped_by: self.equipped_by.or_else(|| old?.equipped_by),
        };
        validate(&item, SnapshotRecord::Weapon(id))?;
        item.validate_against_patch(patch)?;

        let mut changes = Vec::new();
        if let Some(Some(owner)) = item.equipped_by {
            for other in weapons
                .iter()
                .filter(|w| w.instance_id != id && w.equipped_by == Some(Some(owner)))
            {
                let displaced = WeaponItem {
                    equipped_by: None,
                    ..other.clone()
                };
                validate(&displaced, SnapshotRecord::Weapon(other.instance_id))?;
                displaced.validate_against_patch(patch)?;
                changes.push(displaced);
            }
        }
        if old != Some(&item) {
            changes.push(item);
        }
        Ok(changes)
    }
}

impl ResonatorObservation {
    pub fn merge(
        self,
        id: u32,
        resonators: &[ResonatorState],
        patch: &GameDataBundle,
    ) -> Changes<ResonatorState> {
        let old = resonators.iter().find(|r| r.resonator_id == id);
        let prior = old.and_then(|r| r.forte.as_ref());
        let forte = match self.forte {
            Some(f) => Some(ForteLevels {
                normal: f.normal.or_else(|| prior?.normal),
                skill: f.skill.or_else(|| prior?.skill),
                circuit: f.circuit.or_else(|| prior?.circuit),
                liberation: f.liberation.or_else(|| prior?.liberation),
                intro: f.intro.or_else(|| prior?.intro),
            }),
            None => prior.cloned(),
        };
        let item = ResonatorState {
            resonator_id: catalog_id("resonatorId", Some(id), self.resonator_id)?,
            level: self.level.or_else(|| old?.level),
            ascension: self.ascension.or_else(|| old?.ascension),
            resonance_chain: self.resonance_chain.or_else(|| old?.resonance_chain),
            forte,
            inherent_skills: self.inherent_skills.or_else(|| old?.inherent_skills),
            minor_nodes: self.minor_nodes.or_else(|| old?.minor_nodes),
        };
        validate(&item, SnapshotRecord::Resonator(id))?;
        item.validate_against_patch(patch)?;
        Ok(if old == Some(&item) {
            vec![]
        } else {
            vec![item]
        })
    }
}
