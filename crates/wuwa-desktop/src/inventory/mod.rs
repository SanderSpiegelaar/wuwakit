//! Single writer for stable readings and player decisions. Run on the Watch worker.
use std::collections::{BTreeMap, HashMap};

use anyhow::{Result, anyhow, ensure};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use wuwakit_schema::{
    EchoItem, EchoObservation, GameDataBundle, RecordKind, ResonatorObservation, ResonatorState,
    Upsert, ValidationError, WeaponItem, WeaponObservation,
    matching::{CaptureSession, ItemMatch},
};

use crate::store::{Item, ScreenGroup, Store};

type Times = BTreeMap<ScreenGroup, i64>;

#[derive(Clone, Debug, PartialEq)]
pub enum Observation {
    Echo(EchoObservation),
    Weapon(WeaponObservation),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Pending {
    pub observation: PendingItem,
    pub candidates: Vec<Uuid>,
    pub(crate) screen_times: Times,
}

#[derive(Debug, PartialEq)]
pub enum Outcome {
    Saved(Uuid),
    Pending(Uuid),
    Ignored,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum PendingItem {
    Echo(EchoItem),
    Weapon(WeaponItem),
}

pub struct Inventory<'a> {
    store: Store,
    patch: &'a GameDataBundle,
    echoes: Vec<EchoItem>,
    weapons: Vec<WeaponItem>,
    resonators: Vec<ResonatorState>,
    times: HashMap<String, Times>,
    pending: BTreeMap<Uuid, Pending>,
    session: CaptureSession,
    selected: Option<Uuid>,
}

fn checked<T>(result: Result<T, Vec<ValidationError>>) -> Result<T> {
    result.map_err(|errors| anyhow!("Invalid inventory change: {errors:?}"))
}

fn echo(record: EchoItem) -> Upsert {
    Upsert::Echo {
        id: record.instance_id.to_string(),
        record,
    }
}

fn weapon(record: WeaponItem) -> Upsert {
    Upsert::Weapon {
        id: record.instance_id.to_string(),
        record,
    }
}

fn resonator(record: ResonatorState) -> Upsert {
    Upsert::Resonator {
        id: record.resonator_id.to_string(),
        record,
    }
}

fn key(upsert: &Upsert) -> &str {
    match upsert {
        Upsert::Echo { id, .. } | Upsert::Weapon { id, .. } | Upsert::Resonator { id, .. } => id,
    }
}

fn placement_time(times: &Times) -> Option<i64> {
    use ScreenGroup::*;
    [EchoBag, ResonatorEchoes, WeaponInventory]
        .into_iter()
        .filter_map(|group| times.get(&group).copied())
        .max()
}

impl<'a> Inventory<'a> {
    pub async fn load(store: Store, patch: &'a GameDataBundle) -> Result<Self> {
        let mut inventory = Self {
            pending: store.pending().await?,
            store,
            patch,
            echoes: vec![],
            weapons: vec![],
            resonators: vec![],
            times: HashMap::new(),
            session: CaptureSession::default(),
            selected: None,
        };
        for item in inventory.store.items().await? {
            inventory.apply(item);
        }
        Ok(inventory)
    }

    pub fn echoes(&self) -> &[EchoItem] {
        &self.echoes
    }
    pub fn weapons(&self) -> &[WeaponItem] {
        &self.weapons
    }
    pub fn resonators(&self) -> &[ResonatorState] {
        &self.resonators
    }
    pub fn pending(&self) -> &BTreeMap<Uuid, Pending> {
        &self.pending
    }

    /// Call on pause, stable Unknown, or leaving Upgrade/Tune without a stable final reading.
    pub fn end_session(&mut self) {
        self.session = CaptureSession::default();
        self.selected = None;
    }

    fn apply(&mut self, item: Item) {
        let existed = self
            .times
            .insert(key(&item.upsert).to_owned(), item.screen_times)
            .is_some();
        match item.upsert {
            Upsert::Echo { record, .. } => {
                if existed {
                    self.echoes.retain(|e| e.instance_id != record.instance_id);
                }
                self.echoes.push(record);
            }
            Upsert::Weapon { record, .. } => {
                if existed {
                    self.weapons.retain(|w| w.instance_id != record.instance_id);
                }
                self.weapons.push(record);
            }
            Upsert::Resonator { record, .. } => {
                if existed {
                    self.resonators
                        .retain(|r| r.resonator_id != record.resonator_id);
                }
                self.resonators.push(record);
            }
        }
    }

    async fn commit(
        &mut self,
        mut changes: Vec<Upsert>,
        mut times: Times,
        resolved: Option<Uuid>,
    ) -> Result<bool> {
        // Schema merges return displaced records first and the observed item last.
        let mut items = vec![];
        if let Some((target, displaced)) = changes.split_last_mut() {
            let mut screen_times = self.times.get(key(target)).cloned().unwrap_or_default();
            if times
                .iter()
                .any(|(group, time)| screen_times.get(group).is_some_and(|last| last > time))
            {
                return Ok(false);
            }
            // A bag can confirm the owner without seeing the pending Echo's slot.
            let slot_time = times.remove(&ScreenGroup::EchoSlot).or_else(|| {
                // Older pending rows only recorded the screen that showed the slot.
                resolved.and_then(|_| times.get(&ScreenGroup::ResonatorEchoes).copied())
            });
            let placement = slot_time.or_else(|| placement_time(&times));
            // A newer screen already placed this item, so this reading moves nothing.
            let placed = placement_time(&screen_times) > placement;
            if placed {
                match target {
                    Upsert::Echo { record, .. } => {
                        let id = record.instance_id;
                        if let Some(old) = self.echoes.iter().find(|e| e.instance_id == id) {
                            record.equipped_by = old.equipped_by;
                            record.equipped_slot = old.equipped_slot;
                        }
                    }
                    Upsert::Weapon { record, .. } => {
                        let id = record.instance_id;
                        if let Some(old) = self.weapons.iter().find(|w| w.instance_id == id) {
                            record.equipped_by = old.equipped_by;
                        }
                    }
                    Upsert::Resonator { .. } => {}
                }
            }
            screen_times.extend(&times);
            for other in displaced.iter().filter(|_| !placed) {
                let mut prior = self.times[key(other)].clone();
                if placement_time(&prior) > placement {
                    match target {
                        Upsert::Echo { record, .. } => {
                            record.equipped_by = None;
                            record.equipped_slot = None;
                        }
                        Upsert::Weapon { record, .. } => record.equipped_by = None,
                        Upsert::Resonator { .. } => unreachable!(),
                    }
                } else {
                    // Losing the place is news too. An older reading must not restore it.
                    for (&group, &time) in &times {
                        let last = prior.entry(group).or_insert(time);
                        *last = time.max(*last);
                    }
                    items.push(Item {
                        upsert: other.clone(),
                        screen_times: prior,
                    });
                }
            }
            items.push(Item {
                upsert: target.clone(),
                screen_times,
            });
        }
        self.store.save_inventory(items.clone(), resolved).await?;
        for item in items {
            self.apply(item);
        }
        if let Some(id) = resolved {
            self.pending.remove(&id);
        }
        Ok(true)
    }

    pub async fn observe_resonator(
        &mut self,
        group: ScreenGroup,
        time: i64,
        read: ResonatorObservation,
    ) -> Result<bool> {
        ensure!(
            matches!(
                group,
                ScreenGroup::ResonatorAttributes
                    | ScreenGroup::ResonatorForte
                    | ScreenGroup::ResonatorChain
            ),
            "Expected Resonator screen"
        );
        self.selected = None;
        let Some(id) = read.resonator_id else {
            return Ok(false);
        };
        let mut changes = checked(read.merge(id, &self.resonators, self.patch))?;
        if changes.is_empty() {
            changes.extend(
                self.resonators
                    .iter()
                    .find(|r| r.resonator_id == id)
                    .cloned(),
            );
        }
        let saved = self
            .commit(
                changes.into_iter().map(resonator).collect(),
                [(group, time)].into(),
                None,
            )
            .await?;
        Ok(saved)
    }

    pub async fn observe(
        &mut self,
        group: ScreenGroup,
        time: i64,
        read: Observation,
    ) -> Result<Outcome> {
        use ScreenGroup::*;
        let continuous = matches!(group, EchoUpgrade | EchoTune);
        let mut session = CaptureSession::default();
        let session = if continuous {
            let Some(id) = self.selected else {
                return Ok(Outcome::Ignored);
            };
            session.upgrade_or_tune = Some(id);
            &session
        } else {
            self.selected = None;
            &self.session
        };
        let matched = match (&read, group) {
            (Observation::Echo(e), EchoBag | ResonatorEchoes | EchoUpgrade | EchoTune) => {
                e.match_item(&self.echoes, Some(session))
            }
            (Observation::Weapon(w), WeaponInventory) => w.match_item(&self.weapons, Some(session)),
            _ => anyhow::bail!("Observation does not match screen"),
        };
        let existing = if continuous {
            self.selected.and_then(|id| self.pending.get_key_value(&id))
        } else {
            match matched {
                ItemMatch::Wait => return Ok(Outcome::Ignored),
                ItemMatch::Known(_) => return self.accept(read, matched, group, time).await,
                _ => {}
            }
            let same = self
                .pending
                .iter()
                .find(|(_, p)| p.observation.read() == read);
            same.or_else(|| {
                let mut compatible = self
                    .pending
                    .iter()
                    .filter(|(_, p)| p.observation.matches(&read));
                let first = compatible.next();
                first.filter(|_| compatible.next().is_none())
            })
        };
        let (id, mut times, candidates) = match (existing, &matched) {
            (Some((&id, p)), _) => (id, p.screen_times.clone(), p.candidates.clone()),
            (None, ItemMatch::Unclear(ids)) => (Uuid::new_v4(), Times::new(), ids.clone()),
            _ => return self.accept(read, matched, group, time).await,
        };
        if times.insert(group, time).is_some_and(|last| last > time) {
            return Ok(Outcome::Ignored);
        }
        let old = existing.map(|(_, p)| &p.observation);
        let observation = match read {
            Observation::Echo(e) => {
                let prior = match old {
                    Some(PendingItem::Echo(item)) => std::slice::from_ref(item),
                    _ => &[],
                };
                if continuous && e.match_item(prior, Some(session)) == ItemMatch::Wait {
                    self.selected = None;
                    return Ok(Outcome::Ignored);
                }
                if e.equipped_slot.is_some() {
                    let last = times.entry(EchoSlot).or_insert(time);
                    *last = time.max(*last);
                }
                let changed = checked(e.merge(id, prior, self.patch))?;
                PendingItem::Echo(
                    changed
                        .into_iter()
                        .next()
                        .unwrap_or_else(|| prior[0].clone()),
                )
            }
            Observation::Weapon(w) => {
                let prior = match old {
                    Some(PendingItem::Weapon(item)) => std::slice::from_ref(item),
                    _ => &[],
                };
                let changed = checked(w.merge(id, prior, self.patch))?;
                PendingItem::Weapon(
                    changed
                        .into_iter()
                        .next()
                        .unwrap_or_else(|| prior[0].clone()),
                )
            }
        };
        let pending = Pending {
            observation,
            candidates,
            screen_times: times,
        };
        self.store.save_pending(id, &pending).await?;
        self.selected = matches!(pending.observation, PendingItem::Echo(_)).then_some(id);
        self.pending.insert(id, pending);
        self.session.seen.insert(id);
        Ok(Outcome::Pending(id))
    }

    async fn accept(
        &mut self,
        read: Observation,
        matched: ItemMatch,
        group: ScreenGroup,
        time: i64,
    ) -> Result<Outcome> {
        let id = match matched {
            ItemMatch::Known(id) => id,
            ItemMatch::New => Uuid::new_v4(),
            _ => {
                self.selected = None;
                return Ok(Outcome::Ignored);
            }
        };
        let is_echo = matches!(read, Observation::Echo(_));
        let changes = self.merge(id, read)?;
        if !self.commit(changes, [(group, time)].into(), None).await? {
            return Ok(Outcome::Ignored);
        }
        self.session.seen.insert(id);
        self.selected = is_echo.then_some(id);
        Ok(Outcome::Saved(id))
    }

    fn merge(&self, id: Uuid, read: Observation) -> Result<Vec<Upsert>> {
        Ok(match read {
            Observation::Echo(e) => {
                let mut changes = checked(e.merge(id, &self.echoes, self.patch))?;
                if changes.is_empty() {
                    changes.extend(self.echoes.iter().find(|e| e.instance_id == id).cloned());
                }
                changes.into_iter().map(echo).collect()
            }
            Observation::Weapon(w) => {
                let mut changes = checked(w.merge(id, &self.weapons, self.patch))?;
                if changes.is_empty() {
                    changes.extend(self.weapons.iter().find(|w| w.instance_id == id).cloned());
                }
                changes.into_iter().map(weapon).collect()
            }
        })
    }

    /// None means the player chose a new item. Recheck the chosen candidate against current records.
    pub async fn answer(&mut self, pending_id: Uuid, same: Option<Uuid>) -> Result<Uuid> {
        let pending = self
            .pending
            .get(&pending_id)
            .ok_or_else(|| anyhow!("Unknown match"))?;
        let read = pending.observation.read();
        let id = same.unwrap_or(pending_id);
        if same.is_some() {
            ensure!(pending.candidates.contains(&id), "Not a candidate");
            let matched = match &read {
                Observation::Echo(e) => self
                    .echoes
                    .iter()
                    .find(|item| item.instance_id == id)
                    .map(|item| e.match_item(std::slice::from_ref(item), None)),
                Observation::Weapon(w) => self
                    .weapons
                    .iter()
                    .find(|item| item.instance_id == id)
                    .map(|item| w.match_item(std::slice::from_ref(item), None)),
            };
            ensure!(
                matches!(matched, Some(ItemMatch::Known(_) | ItemMatch::Unclear(_))),
                "Candidate no longer matches"
            );
        } else {
            ensure!(
                !self.times.contains_key(&id.to_string()),
                "Item already exists"
            );
        }
        let changes = self.merge(id, read)?;
        ensure!(
            self.commit(changes, pending.screen_times.clone(), Some(pending_id))
                .await?,
            "A newer reading superseded this match"
        );
        if self.selected == Some(pending_id) {
            self.selected = Some(id);
        }
        if self.session.seen.remove(&pending_id) {
            self.session.seen.insert(id);
        }
        Ok(id)
    }

    pub async fn dismiss(&mut self, id: Uuid) -> Result<()> {
        self.store.save_inventory(vec![], Some(id)).await?;
        self.pending.remove(&id);
        self.forget(id);
        Ok(())
    }

    pub async fn add_copy(&mut self, original: Uuid) -> Result<Uuid> {
        let id = Uuid::new_v4();
        let changes = if let Some(item) = self.echoes.iter().find(|e| e.instance_id == original) {
            checked(item.second_copy(id, &self.echoes, self.patch))?
                .into_iter()
                .map(echo)
                .collect()
        } else {
            let item = self
                .weapons
                .iter()
                .find(|w| w.instance_id == original)
                .ok_or_else(|| anyhow!("Unknown item"))?;
            checked(item.second_copy(id, &self.weapons, self.patch))?
                .into_iter()
                .map(weapon)
                .collect()
        };
        self.commit(changes, Times::new(), None).await?;
        Ok(id)
    }

    pub async fn remove(&mut self, id: Uuid) -> Result<()> {
        let kind = if self.echoes.iter().any(|e| e.instance_id == id) {
            RecordKind::Echo
        } else {
            RecordKind::Weapon
        };
        self.store.remove_item(kind, id).await?;
        self.echoes.retain(|e| e.instance_id != id);
        self.weapons.retain(|w| w.instance_id != id);
        self.times.remove(&id.to_string());
        self.forget(id);
        Ok(())
    }

    fn forget(&mut self, id: Uuid) {
        self.session.seen.remove(&id);
        if self.selected == Some(id) {
            self.selected = None;
        }
    }
}

impl PendingItem {
    fn matches(&self, read: &Observation) -> bool {
        fn agrees<T: PartialEq>(a: Option<T>, b: Option<T>) -> bool {
            a.zip(b).is_none_or(|(a, b)| a == b)
        }
        // Mark this copy seen to rule out earlier states while allowing unread fields.
        let mut session = CaptureSession::default();
        let result = match (self, read) {
            (Self::Echo(e), Observation::Echo(r))
                if agrees(e.equipped_by, r.equipped_by)
                    && agrees(e.equipped_slot, r.equipped_slot)
                    && agrees(e.locked, r.locked)
                    && agrees(e.discarded, r.discarded) =>
            {
                session.seen.insert(e.instance_id);
                r.match_item(std::slice::from_ref(e), Some(&session))
            }
            (Self::Weapon(w), Observation::Weapon(r)) if agrees(w.equipped_by, r.equipped_by) => {
                session.seen.insert(w.instance_id);
                r.match_item(std::slice::from_ref(w), Some(&session))
            }
            _ => return false,
        };
        matches!(result, ItemMatch::Known(_) | ItemMatch::Unclear(_))
    }

    fn read(&self) -> Observation {
        match self {
            Self::Echo(e) => Observation::Echo(EchoObservation {
                echo_id: Some(e.echo_id),
                sonata_id: e.sonata_id,
                cost: e.cost,
                rarity: e.rarity,
                level: e.level,
                main_stat: e.main_stat,
                substats: e.substats.clone(),
                equipped_by: e.equipped_by,
                equipped_slot: e.equipped_slot,
                locked: e.locked,
                discarded: e.discarded,
            }),
            Self::Weapon(w) => Observation::Weapon(WeaponObservation {
                weapon_id: Some(w.weapon_id),
                level: w.level,
                ascension: w.ascension,
                rank: w.rank,
                equipped_by: w.equipped_by,
            }),
        }
    }
}

#[cfg(test)]
mod tests;
