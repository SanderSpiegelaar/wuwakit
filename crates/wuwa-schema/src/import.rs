//! Review imports against a frozen account. Converters supply partial WOS rows
//! with fresh UUIDs for prospective copies. Only WOS can assert a stored ID.
//! An observed value wins, including explicit null. CORE-11 preserves omissions.

use crate::{
    EchoItem, GameDataBundle, ResonatorObservation, SnapshotRecord, ValidationCode::*,
    ValidationError, WosDocument, matching::ItemMatch, validate_wos_json,
    validation::invalid as error,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use ts_rs::TS;
use uuid::Uuid;

// 32 rows matching a full Echo bag take 3.74 MB of candidate UUIDs in JSON.
const MAX_CANDIDATES: usize = 96_000;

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
    Defer { row: Uuid },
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
    // Source rows deferred by the player or blocked by a deferred match.
    #[serde(default)]
    pub skipped: Vec<SnapshotRecord>,
    pub unsupported_fields: Vec<String>,
    pub errors: Vec<ValidationError>,
}

struct Pending<T> {
    row: Uuid,
    id: Uuid,
    new: bool,
    claims: bool,
    changes: Vec<T>,
}

// A claim without a slot can displace any worn Echo if the owner runs out of space.
fn blocked_by_capacity(
    stored: &[EchoItem],
    pending: &[Pending<EchoItem>],
    protected: &HashSet<Uuid>,
) -> Vec<Uuid> {
    let mut owners: HashMap<_, _> = stored
        .iter()
        .filter_map(|e| Some((e.instance_id, e.equipped_by.flatten()?)))
        .collect();
    let mut incoming = Vec::new();
    let mut displaced = HashSet::new();
    for item in pending.iter().filter(|item| !protected.contains(&item.id)) {
        for echo in &item.changes {
            if echo.instance_id != item.id {
                displaced.insert(echo.instance_id);
            } else if let Some(owner) = echo.equipped_by.flatten() {
                if owners.insert(item.id, owner) != Some(owner) {
                    incoming.push((item.id, owner));
                }
            } else {
                owners.remove(&item.id);
            }
        }
    }
    for item in pending.iter().filter(|item| item.claims) {
        displaced.remove(&item.id);
    }
    let at_risk: HashSet<_> = protected.iter().filter_map(|id| owners.get(id)).collect();
    let mut counts = HashMap::new();
    for (id, owner) in &owners {
        if at_risk.contains(owner) && !displaced.contains(id) {
            *counts.entry(*owner).or_insert(0) += 1;
        }
    }
    incoming
        .into_iter()
        .filter_map(|(id, owner)| counts.get(&owner).is_some_and(|&n| n > 5).then_some(id))
        .collect()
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
    let json = serde_json::to_string(records).map_err(|e| vec![error("$", e.to_string())])?;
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
        skipped: vec![],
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
        plan.skipped.clear();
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
        plan.skipped.clear();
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
            let (ImportAnswer::Same { row, .. }
            | ImportAnswer::New { row }
            | ImportAnswer::Defer { row }) = *answer;
            if choices.insert(row, answer).is_some() {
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
        // WOS exports carry the patch they came from. Each merge checks the selected catalog.
        if self.before.patch != bundle.patch
            || (matches!(self.source, ImportSource::Observations { .. })
                && records.patch != bundle.patch)
        {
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
        let mut candidate_count = 0;
        // Both item kinds use the same CORE-11 API. Direct and exact rows claim their
        // stored copy first, whatever the row order. Each copy matches one row.
        macro_rules! items {
            ($field:ident, $kind:ident, $observe:expr $(, $slot:ident, $hint:ident, $capacity:ident)?) => {{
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
                        let ItemMatch::Known(id) = item.observation().match_item(&free, None) else {
                            continue;
                        };
                        let owner = free.iter().find(|old| old.instance_id == id).and_then(|old| old.equipped_by);
                        if !same_owner || (owner.is_some() && owner == item.equipped_by) {
                            exact.insert(row, id);
                            free.retain(|old| old.instance_id != id);
                        }
                    }
                }
                let mut pending = Vec::new();
                let mut protected = HashSet::new();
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
                    let (id, new) = match found {
                        ItemMatch::Known(id) => (id, false),
                        ItemMatch::New => (row, true),
                        ItemMatch::Unclear(candidates) => {
                            let Some(choice) = choices.remove(&row) else {
                                // Even an unanswered observation must be legal on its own.
                                read.merge(row, &[], bundle).map_err(|e| at(&path, e))?;
                                candidate_count += candidates.len();
                                if candidate_count > MAX_CANDIDATES {
                                    return Err(vec![error(&path, "Too many possible matches. Import fewer items at a time.")]);
                                }
                                self.matches.push(ImportMatch::Unclear { row: key, candidates });
                                continue;
                            };
                            match *choice {
                                ImportAnswer::Same {target, ..} if candidates.contains(&target) => (target, false),
                                ImportAnswer::New { .. } => (row, true),
                                ImportAnswer::Same { .. } => return Err(vec![error(&path, "Answer is not a candidate")]),
                                ImportAnswer::Defer { .. } => {
                                    read.merge(row, &[], bundle).map_err(|e| at(&path, e))?;
                                    self.skipped.push(key);
                                    protected.extend(candidates);
                                    continue;
                                }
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
                    $(let changes = {
                        let mut changes = changes;
                        if keep_omitted && let Some(echo) = changes.iter_mut().find(|e| e.instance_id == row) {
                            echo.$hint = None;
                        }
                        changes
                    };)?
                    pending.push(Pending { row, id, new, claims, changes });
                }
                // A move into a protected slot also has to keep its old slot, transitively.
                if !protected.is_empty() {
                    let mut dependents: HashMap<Uuid, Vec<Uuid>> = HashMap::new();
                    for item in &pending {
                        for change in &item.changes {
                            if change.instance_id != item.id {
                                dependents.entry(change.instance_id).or_default().push(item.id);
                            }
                        }
                    }
                    let mut blocked: Vec<_> = protected.iter().copied().collect();
                    while !blocked.is_empty() {
                        while let Some(id) = blocked.pop() {
                            for next in dependents.remove(&id).unwrap_or_default() {
                                if protected.insert(next) {
                                    blocked.push(next);
                                }
                            }
                        }
                        $(blocked = $capacity(stored, &pending, &protected);
                        protected.extend(&blocked);)?
                    }
                }
                for Pending { row, id, new, claims, changes } in pending {
                    let key = SnapshotRecord::$kind(row);
                    if protected.contains(&id) {
                        self.skipped.push(key);
                        continue;
                    }
                    if claims {
                        claimed.insert(id);
                    }
                    let target = SnapshotRecord::$kind(id);
                    self.matches.push(if new {
                        ImportMatch::New { row: key }
                    } else {
                        ImportMatch::Matched { row: key, target }
                    });
                    for change in changes {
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
                        if !keep && !protected.contains(&item.instance_id) {
                            item.equipped_by = None;
                            item.$slot = None;
                        }
                    }
                })?
                for (old, new) in stored.iter().zip(output) {
                    // A fingerprint is derived locally and may be absent from stored rows.
                    $(let derived = std::mem::replace(&mut new.$hint, old.$hint.clone());)?
                    if old != new {
                        $(new.$hint = derived;)?
                        self.changed.push(SnapshotRecord::$kind(new.instance_id));
                    }
                }
            }};
        }
        items!(
            echoes,
            Echo,
            crate::EchoItem::into_observation,
            equipped_slot,
            fingerprint,
            blocked_by_capacity
        );
        items!(weapons, Weapon, |w: crate::WeaponItem| w.observation());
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
