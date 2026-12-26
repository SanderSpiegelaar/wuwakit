//! Match before merging. Imports pass no session. Watch Mode owns session boundaries.

use std::collections::HashSet;
use uuid::Uuid;

use crate::{
    EchoItem, EchoObservation, GameDataBundle, StatRoll, ValidationCode, ValidationError,
    WeaponItem, WeaponObservation, fingerprint::tenths,
};

#[derive(Default)]
pub struct CaptureSession {
    pub seen: HashSet<Uuid>,
    /// Only set while continuously upgrading or tuning this Echo.
    pub upgrade_or_tune: Option<Uuid>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum ItemMatch {
    Known(Uuid),
    New,
    Unclear(Vec<Uuid>),
    /// No reliable target. Do not persist or queue the reading.
    Wait,
}

pub enum Answer {
    Same(Uuid),
    New(Uuid),
}

type Owner = Option<Option<u32>>;

fn compare<T: PartialEq>(a: Option<T>, b: Option<T>) -> Option<bool> {
    a.zip(b).map(|(a, b)| a == b)
}

fn same_roll(a: StatRoll, b: StatRoll) -> bool {
    a.key == b.key && tenths(a.value).is_some_and(|v| Some(v) == tenths(b.value))
}

fn contains_all(read: &[StatRoll], stored: &[StatRoll]) -> bool {
    stored
        .iter()
        .all(|&a| read.iter().any(|&b| same_roll(a, b)))
}

fn choose<const N: usize>(
    owner: Owner,
    session: Option<&CaptureSession>,
    items: impl Iterator<Item = (Uuid, Owner, [Option<bool>; N], bool)>,
) -> ItemMatch {
    let mut candidates = Vec::new();
    let mut best = None;
    for (id, stored_owner, fields, earlier) in items {
        let seen = session.is_some_and(|s| s.seen.contains(&id));
        if fields == [Some(true); N] {
            let priority = (
                owner.is_none() || owner != stored_owner,
                seen,
                stored_owner.flatten().is_some(),
                id,
            );
            if best.is_none_or(|old| priority < old) {
                best = Some(priority);
            }
        } else if !fields.contains(&Some(false)) || (!seen && earlier) {
            candidates.push(id);
        }
    }
    if let Some((_, _, _, id)) = best {
        ItemMatch::Known(id)
    } else if candidates.is_empty() {
        ItemMatch::New
    } else {
        candidates.sort_unstable();
        ItemMatch::Unclear(candidates)
    }
}

impl EchoObservation {
    pub fn match_item(&self, echoes: &[EchoItem], session: Option<&CaptureSession>) -> ItemMatch {
        if let Some(session) = session {
            if let Some(id) = session.upgrade_or_tune {
                return match echoes.iter().find(|e| e.instance_id == id) {
                    Some(e) if self.echo_id.is_none_or(|read| read == e.echo_id) => {
                        ItemMatch::Known(id)
                    }
                    _ => ItemMatch::Wait,
                };
            }
            if self.sonata_id.is_none() {
                return ItemMatch::Wait;
            }
        }
        let Some(id) = self.echo_id else {
            return ItemMatch::Wait;
        };
        let items = echoes.iter().filter(|e| e.echo_id == id).map(|e| {
            let rolls = self.substats.as_ref().zip(e.substats.as_ref());
            let retained = rolls.is_some_and(|(new, old)| contains_all(new, old));
            let sonata = compare(self.sonata_id, e.sonata_id);
            let rarity = compare(self.rarity, e.rarity);
            let main = self.main_stat.zip(e.main_stat);
            let fields = [
                sonata,
                rarity,
                compare(self.cost, e.cost),
                compare(self.level, e.level),
                main.map(|(a, b)| same_roll(a, b)),
                rolls.map(|(a, b)| a.len() == b.len() && retained),
            ];
            let fully_tuned =
                // Only a 5-star has five slots, so an unread rarity does not matter.
                [self.rarity, e.rarity].iter().all(|r| r.is_none_or(|r| r == 5))
                    && self.substats.as_ref().is_some_and(|s| s.len() == 5);
            // An unknown field cannot rule out an earlier state.
            let earlier = sonata != Some(false)
                && rarity != Some(false)
                && main.is_none_or(|(a, b)| a.key == b.key)
                && no_higher(e.level, self.level)
                && (rolls.is_none() || retained || fully_tuned);
            (e.instance_id, e.equipped_by, fields, earlier)
        });
        choose(self.equipped_by, session, items)
    }
}

fn no_higher(old: Option<u8>, new: Option<u8>) -> bool {
    old.zip(new).is_none_or(|(a, b)| a <= b)
}

impl WeaponObservation {
    pub fn match_item(
        &self,
        weapons: &[WeaponItem],
        session: Option<&CaptureSession>,
    ) -> ItemMatch {
        let Some(id) = self.weapon_id else {
            return ItemMatch::Wait;
        };
        let items = weapons.iter().filter(|w| w.weapon_id == id).map(|w| {
            let fields = [
                compare(self.level, w.level),
                compare(self.ascension, w.ascension),
                compare(self.rank, w.rank),
            ];
            let earlier = no_higher(w.level, self.level)
                && no_higher(w.ascension, self.ascension)
                && no_higher(w.rank, self.rank);
            (w.instance_id, w.equipped_by, fields, earlier)
        });
        choose(self.equipped_by, session, items)
    }
}

fn fresh(id: Uuid, mut ids: impl Iterator<Item = Uuid>) -> Result<Uuid, Vec<ValidationError>> {
    if ids.any(|stored| stored == id) {
        return Err(vec![ValidationError {
            code: ValidationCode::DuplicateInstanceId,
            path: "instanceId".into(),
            message: "New item requires an unused ID".into(),
        }]);
    }
    Ok(id)
}

impl ItemMatch {
    fn resolve(
        self,
        answer: Answer,
        ids: impl Iterator<Item = Uuid>,
    ) -> Result<Uuid, Vec<ValidationError>> {
        match (self, answer) {
            (Self::Unclear(candidates), Answer::Same(id)) if candidates.contains(&id) => Ok(id),
            (Self::Unclear(_) | Self::New, Answer::New(id)) => fresh(id, ids),
            _ => Err(vec![ValidationError {
                code: ValidationCode::InvalidInstanceId,
                path: "instanceId".into(),
                message: "Answer does not match the current candidates".into(),
            }]),
        }
    }
}

impl EchoObservation {
    pub fn resolve(
        self,
        answer: Answer,
        echoes: &[EchoItem],
        session: Option<&CaptureSession>,
        patch: &GameDataBundle,
    ) -> Result<Vec<EchoItem>, Vec<ValidationError>> {
        let id = self
            .match_item(echoes, session)
            .resolve(answer, echoes.iter().map(|e| e.instance_id))?;
        self.merge(id, echoes, patch)
    }
}

impl WeaponObservation {
    pub fn resolve(
        self,
        answer: Answer,
        weapons: &[WeaponItem],
        session: Option<&CaptureSession>,
        patch: &GameDataBundle,
    ) -> Result<Vec<WeaponItem>, Vec<ValidationError>> {
        let id = self
            .match_item(weapons, session)
            .resolve(answer, weapons.iter().map(|w| w.instance_id))?;
        self.merge(id, weapons, patch)
    }
}

impl EchoItem {
    pub fn second_copy(
        &self,
        id: Uuid,
        echoes: &[EchoItem],
        patch: &GameDataBundle,
    ) -> Result<Vec<EchoItem>, Vec<ValidationError>> {
        fresh(id, echoes.iter().map(|e| e.instance_id))?;
        EchoObservation {
            echo_id: Some(self.echo_id),
            sonata_id: self.sonata_id,
            cost: self.cost,
            rarity: self.rarity,
            level: self.level,
            main_stat: self.main_stat,
            substats: self.substats.clone(),
            ..Default::default()
        }
        .merge(id, echoes, patch)
    }
}

impl WeaponItem {
    pub fn second_copy(
        &self,
        id: Uuid,
        weapons: &[WeaponItem],
        patch: &GameDataBundle,
    ) -> Result<Vec<WeaponItem>, Vec<ValidationError>> {
        fresh(id, weapons.iter().map(|w| w.instance_id))?;
        WeaponObservation {
            weapon_id: Some(self.weapon_id),
            level: self.level,
            ascension: self.ascension,
            rank: self.rank,
            equipped_by: None,
        }
        .merge(id, weapons, patch)
    }
}
