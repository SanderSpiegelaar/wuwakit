//! Review imports against a frozen account. Converters supply partial WOS rows
//! with fresh UUIDs for prospective copies. Only WOS can assert a stored ID.
//! An observed value wins, including explicit null. CORE-11 preserves omissions.

use crate::{
    EchoObservation, GameDataBundle, ResonatorObservation, SnapshotRecord,
    ValidationCode::*,
    ValidationError, WeaponObservation, WosDocument,
    matching::{Answer, ItemMatch},
    validate_wos_json,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use ts_rs::TS;
use uuid::Uuid;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub enum ImportSource {
    Wos {
        json: String,
    },
    Observations {
        records: WosDocument,
        #[serde(rename = "unsupportedFields")]
        unsupported_fields: Vec<String>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub enum ImportAnswer {
    Same { row: Uuid, target: Uuid },
    New { row: Uuid },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub enum ImportMatch {
    Matched {
        row: SnapshotRecord,
        target: SnapshotRecord,
    },
    New {
        row: SnapshotRecord,
    },
    Unclear {
        row: SnapshotRecord,
        candidates: Vec<Uuid>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export)]
pub struct ImportPlan {
    pub source: ImportSource,
    pub before: WosDocument,
    pub after: WosDocument,
    pub matches: Vec<ImportMatch>,
    // Look up these IDs in before and after, including displaced items.
    pub changed: Vec<SnapshotRecord>,
    pub unsupported_fields: Vec<String>,
    pub errors: Vec<ValidationError>,
}

fn error(path: &str, message: &str) -> ValidationError {
    ValidationError {
        path: path.into(),
        code: InvalidField,
        message: message.into(),
    }
}

/// Resonators that wear more than five Echoes.
fn overfilled(echoes: &[crate::EchoItem]) -> Vec<u32> {
    let mut worn = HashMap::new();
    for owner in echoes.iter().filter_map(|e| e.equipped_by.flatten()) {
        *worn.entry(owner).or_insert(0) += 1;
    }
    worn.retain(|_, n| *n > 5);
    worn.into_keys().collect()
}

pub fn export_wos(records: &WosDocument) -> Result<String, Vec<ValidationError>> {
    let json = serde_json::to_string(records).map_err(|e| vec![error("$", &e.to_string())])?;
    validate_wos_json(&json)?;
    Ok(json)
}

pub fn plan_import(
    source: ImportSource,
    current: &WosDocument,
    bundle: &GameDataBundle,
) -> ImportPlan {
    let mut plan = ImportPlan {
        source,
        before: current.clone(),
        after: current.clone(),
        matches: vec![],
        changed: vec![],
        unsupported_fields: vec![],
        errors: vec![],
    };
    if let ImportSource::Observations {
        unsupported_fields, ..
    } = &plan.source
    {
        plan.unsupported_fields.clone_from(unsupported_fields);
    }
    if let Err(errors) = plan.preview(&[], bundle) {
        plan.unsupported_fields.extend(
            errors
                .iter()
                .filter(|e| e.code == UnknownField)
                .map(|e| e.path.clone()),
        );
        plan.errors = errors;
        plan.after.clone_from(current);
        plan.changed.clear();
        plan.matches.clear();
    }
    plan
}

impl ImportPlan {
    /// Preview answers before committing, including any resulting owner changes.
    pub fn review(
        &self,
        answers: &[ImportAnswer],
        bundle: &GameDataBundle,
    ) -> Result<Self, Vec<ValidationError>> {
        let mut plan = self.clone();
        plan.after.clone_from(&self.before);
        plan.matches.clear();
        plan.changed.clear();
        plan.preview(answers, bundle)?;
        Ok(plan)
    }

    /// Rebuild the result from the source. Never execute edits supplied by a client.
    pub fn apply(
        &self,
        current: &WosDocument,
        answers: &[ImportAnswer],
        bundle: &GameDataBundle,
    ) -> Result<WosDocument, Vec<ValidationError>> {
        if current != &self.before {
            return Err(vec![error("before", "Account changed during review")]);
        }
        if !self.errors.is_empty() {
            return Err(self.errors.clone());
        }
        let reviewed = self.review(answers, bundle)?;
        if *self != reviewed && *self != self.review(&[], bundle)? {
            return Err(vec![error(
                "source",
                "Import no longer matches the preview",
            )]);
        }
        if reviewed
            .matches
            .iter()
            .any(|m| matches!(m, ImportMatch::Unclear { .. }))
        {
            return Err(vec![error("answers", "Answer every unclear match")]);
        }
        Ok(reviewed.after)
    }

    fn preview(
        &mut self,
        answers: &[ImportAnswer],
        bundle: &GameDataBundle,
    ) -> Result<(), Vec<ValidationError>> {
        let mut choices = HashMap::new();
        for answer in answers {
            let (row, choice) = match *answer {
                ImportAnswer::Same { row, target } => (row, Answer::Same(target)),
                ImportAnswer::New { row } => (row, Answer::New(row)),
            };
            if choices.insert(row, choice).is_some() {
                return Err(vec![error("answers", "Duplicate answer")]);
            }
        }
        export_wos(&self.before)?;
        let records = match &self.source {
            ImportSource::Wos { json } => validate_wos_json(json)?,
            ImportSource::Observations { records, .. } => {
                export_wos(records)?;
                records.clone()
            }
        };
        if records.patch != bundle.patch || self.before.patch != bundle.patch {
            return Err(vec![error(
                "patch",
                "Account and import must use the selected patch",
            )]);
        }
        if records.schema_version != bundle.required_wos_schema_version {
            return Err(vec![error(
                "schemaVersion",
                "Bundle requires a different WOS version",
            )]);
        }

        let mut targets = HashSet::new();
        // Both item kinds use the same CORE-11 API. Direct and exact rows claim their
        // stored copy first, whatever the row order. Each copy matches one row.
        macro_rules! items {
            ($field:ident, $kind:ident, $observe:expr $(, $slot:ident, $hint:ident)?) => {{
                let stored = &self.before.$field;
                let output = &mut self.after.$field;
                let mut displaced = Vec::new();
                let mut claimed = HashSet::new();
                let known = |id: &Uuid| stored.iter().any(|old| old.instance_id == *id);
                let wos = matches!(self.source, ImportSource::Wos { .. });
                let mut free = stored.clone();
                let mut exact = HashMap::new();
                if wos {
                    exact.extend(records.$field.iter().map(|r| r.instance_id).filter(known).map(|id| (id, id)));
                    free.retain(|old| !exact.contains_key(&old.instance_id));
                }
                // The same owner tells identical copies apart, so those rows choose first.
                for same_owner in [true, false] {
                    for item in &records.$field {
                        let row = item.instance_id;
                        if exact.contains_key(&row) {
                            continue;
                        }
                        let ItemMatch::Known(id) = ($observe)(item.clone()).match_item(&free, None) else {
                            continue;
                        };
                        let owner = free.iter().find(|old| old.instance_id == id).and_then(|old| old.equipped_by);
                        if !same_owner || (owner.is_some() && owner == item.equipped_by) {
                            exact.insert(row, id);
                            free.retain(|old| old.instance_id != id);
                        }
                    }
                }
                for (i, item) in records.$field.into_iter().enumerate() {
                    let path = format!("{}[{i}]", stringify!($field));
                    let row = item.instance_id;
                    let key = SnapshotRecord::$kind(row);
                    $(let keep_omitted = wos
                        && item.$hint.is_none()
                        && !stored.iter().any(|e| e.instance_id == row && e.$hint.is_some());)?
                    let claims = item.equipped_by.flatten().is_some();
                    let read = ($observe)(item);
                    let found = match exact.get(&row) {
                        Some(&id) => ItemMatch::Known(id),
                        None => read.match_item(&free, None),
                    };
                    let mut new = false;
                    let id = match found {
                        ItemMatch::Known(id) => id,
                        ItemMatch::New => {
                            new = true;
                            row
                        }
                        ItemMatch::Unclear(candidates) => {
                            let Some(choice) = choices.remove(&row) else {
                                // Even an unanswered observation must be legal on its own.
                                read.merge(row, &[], bundle).map_err(|e| at(&path, e))?;
                                self.matches.push(ImportMatch::Unclear { row: key, candidates });
                                continue;
                            };
                            match choice {
                                Answer::Same(id) if candidates.contains(&id) => id,
                                Answer::New(id) => {
                                    new = true;
                                    id
                                }
                                Answer::Same(_) => return Err(vec![error(&path, "Answer is not a candidate")]),
                            }
                        }
                        ItemMatch::Wait => return Err(vec![error(&path, "Missing item identity")]),
                    };
                    if new && known(&row) {
                        return Err(vec![error(&path, "New item requires an unused ID")]);
                    }
                    let changes = read.merge(id, stored, bundle).map_err(|e| at(&path, e))?;
                    if !targets.insert(id) {
                        return Err(vec![error(&path, "Two rows target the same item")]);
                    }
                    if claims {
                        claimed.insert(id);
                    }
                    let target = SnapshotRecord::$kind(id);
                    self.matches.push(if stored.iter().any(|old| old.instance_id == id) {
                        ImportMatch::Matched { row: key, target }
                    } else { ImportMatch::New { row: key } });
                    for change in changes {
                        $(let change = if keep_omitted && change.instance_id == row {
                            crate::EchoItem { $hint: None, ..change }
                        } else { change };)?
                        if change.instance_id != id {
                            displaced.push(change);
                        } else if let Some(old) = output.iter_mut().find(|old| old.instance_id == id) {
                            *old = change;
                        } else {
                            output.push(change);
                        }
                    }
                }
                // During a swap, a displaced item may itself have moved.
                for change in displaced {
                    let id = change.instance_id;
                    let index = stored.iter().position(|old| old.instance_id == id).unwrap();
                    if output[index].equipped_by == stored[index].equipped_by
                        $(&& output[index].$slot == stored[index].$slot)? {
                        if !claimed.contains(&id) {
                            output[index].equipped_by = change.equipped_by;
                        }
                        $(output[index].$slot = change.$slot;)?
                    }
                }
                $(for owner in overfilled(output) {
                    let owner = Some(Some(owner));
                    let claims = output.iter().filter(|e| {
                        e.equipped_by == owner && claimed.contains(&e.instance_id)
                    }).count();
                    if claims == 0 {
                        continue;
                    }
                    for item in output.iter_mut().filter(|e| e.equipped_by == owner) {
                        // Prefer newer claims unless the source itself overfills the owner.
                        let keep = if claims <= 5 {
                            claimed.contains(&item.instance_id)
                        } else {
                            item.$slot.is_some()
                        };
                        if !keep {
                            item.equipped_by = None;
                            item.$slot = None;
                        }
                    }
                })?
                for (old, new) in stored.iter().zip(output) {
                    if old != new {
                        self.changed.push(SnapshotRecord::$kind(new.instance_id));
                    }
                }
            }};
        }
        items!(
            echoes,
            Echo,
            |e: crate::EchoItem| EchoObservation {
                echo_id: Some(e.echo_id),
                sonata_id: e.sonata_id,
                rarity: e.rarity,
                cost: e.cost,
                level: e.level,
                main_stat: e.main_stat,
                substats: e.substats,
                locked: e.locked,
                discarded: e.discarded,
                equipped_by: e.equipped_by,
                equipped_slot: e.equipped_slot,
            },
            equipped_slot,
            fingerprint
        );
        items!(weapons, Weapon, |w: crate::WeaponItem| WeaponObservation {
            weapon_id: Some(w.weapon_id),
            rank: w.rank,
            level: w.level,
            ascension: w.ascension,
            equipped_by: w.equipped_by,
        });
        if !choices.is_empty() {
            return Err(vec![error("answers", "Answer has no unclear match")]);
        }
        for (i, r) in records.resonators.into_iter().enumerate() {
            let id = r.resonator_id;
            let row = SnapshotRecord::Resonator(id);
            let read = ResonatorObservation {
                resonator_id: Some(id),
                level: r.level,
                ascension: r.ascension,
                resonance_chain: r.resonance_chain,
                forte: r.forte,
                inherent_skills: r.inherent_skills,
                minor_nodes: r.minor_nodes,
            };
            let changes = read
                .merge(id, &self.before.resonators, bundle)
                .map_err(|e| at(&format!("resonators[{i}]"), e))?;
            if let Some(old) = self
                .after
                .resonators
                .iter_mut()
                .find(|old| old.resonator_id == id)
            {
                self.matches.push(ImportMatch::Matched { row, target: row });
                if let Some(change) = changes.into_iter().next() {
                    *old = change;
                    self.changed.push(row);
                }
            } else {
                self.matches.push(ImportMatch::New { row });
                self.after.resonators.extend(changes);
            }
        }
        export_wos(&self.after)?;
        Ok(())
    }
}

fn at(path: &str, mut errors: Vec<ValidationError>) -> Vec<ValidationError> {
    for e in &mut errors {
        e.path = format!("{path}.{}", e.path);
    }
    errors
}
