//! Tacet Lab account backup v7. Only the observations in docs/core/interchange-formats.md.
use super::{
    AccountExport, Checked, Object, by_name, display_roll, encode, english, error, object, parse,
    report, take, validate,
};
use crate::{
    EchoItem, ForteLevels, GameDataBundle, ResonatorState, StatKey, StatRoll, ValidationCode::*,
    WeaponItem, WosDocument, import::ImportSource,
};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

const STATS: &[(&str, StatKey)] = &[
    ("hp", StatKey::HpFlat),
    ("atk", StatKey::AtkFlat),
    ("def", StatKey::DefFlat),
    ("hpPercent", StatKey::HpPct),
    ("atkPercent", StatKey::AtkPct),
    ("defPercent", StatKey::DefPct),
    ("critRate", StatKey::CritRate),
    ("critDamage", StatKey::CritDmg),
    ("energyRegen", StatKey::EnergyRegen),
    ("healingBonus", StatKey::HealingBonus),
    ("basicDamage", StatKey::BasicDmg),
    ("heavyDamage", StatKey::HeavyDmg),
    ("skillDamage", StatKey::SkillDmg),
    ("liberationDamage", StatKey::LiberationDmg),
    ("glacioDamage", StatKey::GlacioDmg),
    ("fusionDamage", StatKey::FusionDmg),
    ("electroDamage", StatKey::ElectroDmg),
    ("aeroDamage", StatKey::AeroDmg),
    ("spectroDamage", StatKey::SpectroDmg),
    ("havocDamage", StatKey::HavocDmg),
];

fn roll(mut row: Object, path: &str, loss: &mut Vec<String>) -> Checked<Option<StatRoll>> {
    let name: String = take(&mut row, "key", path)?;
    let value = take(&mut row, "value", path)?;
    report(&row, path, loss);
    let Some((_, key)) = STATS.iter().find(|(k, _)| *k == name) else {
        loss.push(format!("{path}.key = {name} (unknown stat)"));
        return Ok(None);
    };
    Ok(Some(display_roll(*key, value)))
}

fn catalog_id(row: &mut Object, path: &str) -> Checked<u32> {
    let s: String = take(row, "catalogId", path)?;
    s.parse::<u32>()
        .ok()
        .filter(|n| n.to_string() == s && *n > 0)
        .ok_or_else(|| {
            error(
                InvalidField,
                format!("{path}.catalogId"),
                "Expected decimal catalog ID",
            )
        })
}

#[derive(Default)]
struct Links {
    characters: BTreeMap<Uuid, Option<u32>>,
    echoes: BTreeMap<Uuid, Vec<Uuid>>,
    weapons: BTreeMap<Uuid, Vec<Uuid>>,
    seen: BTreeSet<Uuid>,
    partial: bool,
}

impl Links {
    fn id(&mut self, row: &mut Object, path: &str) -> Checked<Uuid> {
        let id: Uuid = take(row, "id", path)?;
        if !self.seen.insert(id) {
            return Err(error(
                DuplicateInstanceId,
                format!("{path}.id"),
                "Repeated UUID",
            ));
        }
        Ok(id)
    }

    fn loadout(&mut self, mut row: Object, path: &str, loss: &mut Vec<String>) -> Checked<()> {
        let owner = take(&mut row, "characterId", path)?;
        if !self.characters.contains_key(&owner) {
            return Err(error(
                UnknownPatchId,
                format!("{path}.characterId"),
                "Missing character",
            ));
        }
        let weapon: String = take(&mut row, "weaponId", path)?;
        if !weapon.is_empty() {
            let id = Uuid::parse_str(&weapon)
                .map_err(|e| error(InvalidInstanceId, format!("{path}.weaponId"), e.to_string()))?;
            self.weapons.entry(id).or_default().push(owner);
        }
        let ids: Vec<Uuid> = take(&mut row, "echoIds", path)?;
        if ids.len() > 5 || ids.iter().collect::<BTreeSet<_>>().len() != ids.len() {
            return Err(error(
                InvalidSlot,
                format!("{path}.echoIds"),
                "Expected at most five distinct Echoes",
            ));
        }
        for id in ids {
            self.echoes.entry(id).or_default().push(owner);
        }
        report(&row, path, loss);
        Ok(())
    }

    fn owner(
        &self,
        row: &mut Object,
        claims: Option<Vec<Uuid>>,
        path: &str,
        bundle: &GameDataBundle,
        loss: &mut Vec<String>,
    ) -> Checked<Option<Option<u32>>> {
        let label = if row.contains_key("equippedByName") {
            Some(take::<String>(row, "equippedByName", path)?)
        } else {
            None
        };
        let claims = claims.unwrap_or_default();
        if row.contains_key("equippedBy") {
            let id = take(row, "equippedBy", path)?;
            let owner = self.characters.get(&id).ok_or_else(|| {
                error(
                    UnknownPatchId,
                    format!("{path}.equippedBy"),
                    "Missing character",
                )
            })?;
            if let Some(n) = *owner {
                if let Some(name) = label
                    && !bundle.entities.resonators.iter().any(|r| {
                        r.id == n
                            && english(&r.entity).is_some_and(|s| s.eq_ignore_ascii_case(&name))
                    })
                {
                    loss.push(format!(
                        "{path}.equippedByName = {name} (conflicts with character)"
                    ));
                } else if claims == [id] {
                    return Ok(Some(Some(n)));
                }
            }
        } else if claims.is_empty() && label.is_none() {
            return Ok(Some(None));
        }
        loss.push(format!(
            "{path}.equippedBy (ambiguous ownership, loadout claims {claims:?})"
        ));
        Ok(None)
    }
}

/// Supply a fresh UUID for each item. The backup's own IDs only link its rows, because a
/// changed item keeps its ID and the review must still be able to store it as a new one.
pub fn import(
    json: &str,
    bundle: &GameDataBundle,
    mut fresh: impl FnMut() -> Uuid,
) -> Checked<ImportSource> {
    let mut root = parse(json, "$")?;
    if root["schemaVersion"] != 7 {
        return Err(error(
            UnsupportedSchemaVersion,
            "schemaVersion",
            "Expected Tacet Lab backup version 7",
        ));
    }
    if root["gameDataVersion"] != "catalog-4.0" || bundle.patch != "4.0" {
        return Err(error(
            UnsupportedSchemaVersion,
            "gameDataVersion",
            "Expected catalog-4.0 and patch 4.0",
        ));
    }
    let root = object(&mut root, "$")?;
    root.remove("schemaVersion");
    root.remove("gameDataVersion");
    if root.contains_key("exportedAt") {
        take::<String>(root, "exportedAt", "$")?;
    }
    for section in ["builds", "theorycraftBuilds", "teams"] {
        if root.get(section).is_some_and(|v| !v.is_array()) {
            return Err(error(InvalidField, section, "Expected an array"));
        }
    }
    if root.get("settings").is_some_and(|v| !v.is_object()) {
        return Err(error(InvalidField, "settings", "Expected an object"));
    }
    let mut records = WosDocument {
        schema_version: bundle.required_wos_schema_version,
        patch: bundle.patch.clone(),
        echoes: vec![],
        weapons: vec![],
        resonators: vec![],
    };
    let mut loss = vec![];
    let mut links = Links::default();
    let entities = &bundle.entities;
    for (i, mut row) in take::<Vec<Object>>(root, "characters", "$")?
        .into_iter()
        .enumerate()
    {
        let path = &format!("characters[{i}]");
        let id = links.id(&mut row, path)?;
        let resonator_id = catalog_id(&mut row, path)?;
        let level = Some(take(&mut row, "level", path)?);
        let resonance_chain = Some(take(&mut row, "sequence", path)?);
        let forte = if row.contains_key("skillLevels") {
            let [normal, skill, circuit, liberation, intro] =
                take::<[u8; 5]>(&mut row, "skillLevels", path)?;
            Some(ForteLevels {
                normal: Some(normal),
                skill: Some(skill),
                circuit: Some(circuit),
                liberation: Some(liberation),
                intro: Some(intro),
            })
        } else {
            None
        };
        report(&row, path, &mut loss);
        let known = entities.resonators.iter().any(|r| r.id == resonator_id);
        links.characters.insert(id, known.then_some(resonator_id));
        if !known {
            loss.push(format!(
                "{path}.catalogId = {resonator_id} (unknown character)"
            ));
            links.partial = true;
            continue;
        }
        records.resonators.push(ResonatorState {
            resonator_id,
            level,
            resonance_chain,
            ascension: None,
            forte,
            inherent_skills: None,
            minor_nodes: None,
        });
    }
    for (i, row) in take::<Vec<Object>>(root, "equippedLoadouts", "$")?
        .into_iter()
        .enumerate()
    {
        links.loadout(row, &format!("equippedLoadouts[{i}]"), &mut loss)?;
    }
    for (i, mut row) in take::<Vec<Object>>(root, "echoes", "$")?
        .into_iter()
        .enumerate()
    {
        let path = &format!("echoes[{i}]");
        let id = links.id(&mut row, path)?;
        let claims = links.echoes.remove(&id);
        let equipped_by = links.owner(&mut row, claims, path, bundle, &mut loss)?;
        let name: String = take(&mut row, "name", path)?;
        let sonata: String = take(&mut row, "sonata", path)?;
        let echo_id = by_name(entities.echoes.iter().map(|r| (r.id, &r.entity)), &name);
        let sonata_id = by_name(entities.sonatas.iter().map(|r| (r.id, &r.entity)), &sonata);
        if echo_id.is_none() {
            loss.push(format!("{path}.name = {name} (unknown or ambiguous Echo)"))
        }
        if sonata_id.is_none() {
            loss.push(format!(
                "{path}.sonata = {sonata} (unknown or ambiguous Sonata)"
            ))
        }
        let cost = Some(take(&mut row, "cost", path)?);
        let rarity = Some(take(&mut row, "rarity", path)?);
        let level = Some(take(&mut row, "level", path)?);
        let locked = Some(take(&mut row, "locked", path)?);
        let main_stat = roll(
            take(&mut row, "mainStat", path)?,
            &format!("{path}.mainStat"),
            &mut loss,
        )?;
        let stats: Vec<Object> = take(&mut row, "subStats", path)?;
        let mut rolls = vec![];
        let count = stats.len();
        for (j, stat) in stats.into_iter().enumerate() {
            if let Some(r) = roll(stat, &format!("{path}.subStats[{j}]"), &mut loss)? {
                rolls.push(r)
            }
        }
        report(&row, path, &mut loss);
        if let Some(echo_id) = echo_id
            && sonata_id.is_some()
            && main_stat.is_some()
            && rolls.len() == count
        {
            records.echoes.push(EchoItem {
                instance_id: fresh(),
                echo_id,
                sonata_id,
                cost,
                rarity,
                level,
                locked,
                main_stat,
                substats: Some(rolls),
                equipped_by,
                discarded: None,
                fingerprint: None,
                equipped_slot: None,
            });
        } else {
            links.partial = true;
        }
    }
    for (i, mut row) in take::<Vec<Object>>(root, "weapons", "$")?
        .into_iter()
        .enumerate()
    {
        let path = &format!("weapons[{i}]");
        let id = links.id(&mut row, path)?;
        let claims = links.weapons.remove(&id);
        let equipped_by = links.owner(&mut row, claims, path, bundle, &mut loss)?;
        let weapon_id = catalog_id(&mut row, path)?;
        let level = Some(take(&mut row, "level", path)?);
        let rank = Some(take(&mut row, "rank", path)?);
        report(&row, path, &mut loss);
        if !entities.weapons.iter().any(|w| w.id == weapon_id) {
            loss.push(format!("{path}.catalogId = {weapon_id} (unknown weapon)"));
            continue;
        }
        records.weapons.push(WeaponItem {
            instance_id: fresh(),
            weapon_id,
            level,
            rank,
            equipped_by,
            ascension: None,
        });
    }
    if let Some(id) = links.echoes.keys().chain(links.weapons.keys()).next() {
        return Err(error(
            InvalidInstanceId,
            "equippedLoadouts",
            format!("Missing inventory item {id}"),
        ));
    }
    if links.partial {
        loss.push("Incomplete equipment views, unclaimed owners unknown".into());
        for owner in records
            .echoes
            .iter_mut()
            .map(|e| &mut e.equipped_by)
            .chain(records.weapons.iter_mut().map(|w| &mut w.equipped_by))
        {
            if *owner == Some(None) {
                *owner = None
            }
        }
    }
    report(root, "$", &mut loss);
    validate(&records, bundle)?;
    Ok(ImportSource::Observations {
        records,
        unsupported_fields: loss,
    })
}

fn encode_roll(roll: StatRoll, path: &str, loss: &mut Vec<String>) -> Option<Value> {
    let Some((name, _)) = STATS.iter().find(|(_, k)| *k == roll.key) else {
        loss.push(format!("{path}.key = {:?} (unsupported stat)", roll.key));
        return None;
    };
    Some(json!({"key":name,"value":display_roll(roll.key,roll.value).value}))
}

struct Loadout<'a> {
    id: Uuid,
    name: &'a str,
    weapon: String,
    echoes: Vec<Uuid>,
}

/// Supply a fresh local UUID per character. Inventory UUIDs are already part of WOS.
/// Pass the same UTC instant as an ISO date and Unix milliseconds for the new backup.
pub fn export(
    doc: &WosDocument,
    bundle: &GameDataBundle,
    exported_at: &str,
    timestamp_ms: u64,
    mut fresh: impl FnMut() -> Uuid,
) -> Checked<AccountExport> {
    validate(doc, bundle)?;
    if bundle.patch != "4.0" {
        return Err(error(
            UnsupportedSchemaVersion,
            "patch",
            "Expected patch 4.0 for catalog-4.0",
        ));
    }
    let mut loss = vec!["patch".into(), "schemaVersion".into()];
    let entities = &bundle.entities;
    let mut characters = vec![];
    let mut loadouts = BTreeMap::new();
    let mut ids: BTreeSet<_> = doc
        .echoes
        .iter()
        .map(|e| e.instance_id)
        .chain(doc.weapons.iter().map(|w| w.instance_id))
        .collect();
    for (i, r) in doc.resonators.iter().enumerate() {
        let path = format!("resonators[{i}]");
        for (k, present) in [
            ("ascension", r.ascension.is_some()),
            ("minorNodes", r.minor_nodes.is_some()),
            ("inherentSkills", r.inherent_skills.is_some()),
        ] {
            if present {
                loss.push(format!("{path}.{k}"))
            }
        }
        let (Some(level), Some(sequence)) = (r.level, r.resonance_chain) else {
            loss.push(format!("{path} (missing level or resonanceChain)"));
            continue;
        };
        let Some(name) = entities
            .resonators
            .iter()
            .find(|row| row.id == r.resonator_id)
            .and_then(|row| english(&row.entity))
        else {
            loss.push(format!("{path}.resonatorId (missing English name)"));
            continue;
        };
        let id = fresh();
        if !ids.insert(id) {
            return Err(error(DuplicateInstanceId, path, "Repeated local UUID"));
        }
        let mut character = json!({
            "id": id, "catalogId": r.resonator_id.to_string(),
            "level": level, "sequence": sequence, "locked": false, "createdAt": timestamp_ms
        });
        if let Some(f) = &r.forte {
            match (f.normal, f.skill, f.circuit, f.liberation, f.intro) {
                (Some(n), Some(s), Some(c), Some(l), Some(i)) => {
                    character["skillLevels"] = json!([n, s, c, l, i]);
                }
                _ => loss.push(format!("{path}.forte (incomplete skill levels)")),
            }
        }
        characters.push(character);
        loadouts.insert(
            r.resonator_id,
            Loadout {
                id,
                name,
                weapon: String::new(),
                echoes: vec![],
            },
        );
    }
    let mut echoes = vec![];
    for (i, e) in doc.echoes.iter().enumerate() {
        let path = format!("echoes[{i}]");
        for (k, present) in [
            ("fingerprint", e.fingerprint.is_some()),
            ("equippedSlot", e.equipped_slot.is_some()),
            ("discarded", e.discarded.is_some()),
        ] {
            if present {
                loss.push(format!("{path}.{k}"))
            }
        }
        let (
            Some(cost),
            Some(rarity),
            Some(level),
            Some(locked),
            Some(main),
            Some(stats),
            Some(set),
            Some(owner),
        ) = (
            e.cost,
            e.rarity,
            e.level,
            e.locked,
            e.main_stat,
            &e.substats,
            e.sonata_id,
            e.equipped_by,
        )
        else {
            loss.push(format!("{path} (incomplete Echo or unknown ownership)"));
            continue;
        };
        let name = entities
            .echoes
            .iter()
            .find(|r| r.id == e.echo_id)
            .and_then(|r| english(&r.entity))
            .filter(|n| {
                by_name(entities.echoes.iter().map(|r| (r.id, &r.entity)), n) == Some(e.echo_id)
            });
        let sonata = entities
            .sonatas
            .iter()
            .find(|r| r.id == set)
            .and_then(|r| english(&r.entity))
            .filter(|n| {
                by_name(entities.sonatas.iter().map(|r| (r.id, &r.entity)), n) == Some(set)
            });
        let main = encode_roll(main, &format!("{path}.mainStat"), &mut loss);
        let subs: Vec<_> = stats
            .iter()
            .enumerate()
            .filter_map(|(j, r)| encode_roll(*r, &format!("{path}.substats[{j}]"), &mut loss))
            .collect();
        if name.is_none() {
            loss.push(format!("{path}.echoId (missing or ambiguous English name)"))
        }
        if sonata.is_none() {
            loss.push(format!(
                "{path}.sonataId (missing or ambiguous English name)"
            ))
        }
        if name.is_none() || sonata.is_none() || main.is_none() || subs.len() != stats.len() {
            continue;
        }
        // Tacet Lab collapses identical copies with the same creation time, even with distinct IDs.
        let created_at = timestamp_ms.checked_sub(i as u64).ok_or_else(|| {
            error(
                InvalidField,
                "exportedAt",
                "Timestamp too early for distinct Echoes",
            )
        })?;
        let mut row = json!({
            "id": e.instance_id, "name": name, "sonata": sonata,
            "cost": cost, "rarity": rarity, "level": level, "locked": locked,
            "mainStat": main, "subStats": subs,
            "source": "import", "excluded": false, "createdAt": created_at
        });
        if let Some(owner) = owner {
            let Some(l) = loadouts.get_mut(&owner) else {
                loss.push(format!(
                    "{path}.equippedBy (owner unavailable, Echo skipped)"
                ));
                continue;
            };
            if l.echoes.len() == 5 {
                return Err(error(InvalidSlot, path, "More than five equipped Echoes"));
            }
            l.echoes.push(e.instance_id);
            row["equippedBy"] = json!(l.id);
            row["equippedByName"] = json!(l.name);
        }
        echoes.push(row);
    }
    let mut weapons = vec![];
    for (i, w) in doc.weapons.iter().enumerate() {
        let path = format!("weapons[{i}]");
        if w.ascension.is_some() {
            loss.push(format!("{path}.ascension"))
        }
        let (Some(level), Some(rank), Some(owner)) = (w.level, w.rank, w.equipped_by) else {
            loss.push(format!("{path} (missing level, rank or ownership)"));
            continue;
        };
        let mut row = json!({
            "id": w.instance_id, "catalogId": w.weapon_id.to_string(),
            "level": level, "rank": rank, "locked": false, "createdAt": timestamp_ms
        });
        if let Some(owner) = owner {
            let Some(l) = loadouts.get_mut(&owner) else {
                loss.push(format!(
                    "{path}.equippedBy (owner unavailable, weapon skipped)"
                ));
                continue;
            };
            l.weapon = w.instance_id.to_string();
            row["equippedBy"] = json!(l.id);
        }
        weapons.push(row);
    }
    let equipped: Vec<_> = loadouts
        .values()
        .filter(|l| !l.echoes.is_empty() || !l.weapon.is_empty())
        .map(|l| {
            json!({
                "id": format!("equipped:{}", l.id), "characterId": l.id,
                "weaponId": l.weapon, "echoIds": l.echoes, "updatedAt": timestamp_ms
            })
        })
        .collect();
    let file = json!({
        "schemaVersion": 7, "gameDataVersion": "catalog-4.0", "exportedAt": exported_at,
        "settings": {"displayName":"Resonator", "privacyMode":false, "background":"signal",
                     "scanIntervalMs":500, "scoreWeights":{}},
        "characters": characters, "echoes": echoes, "weapons": weapons,
        "equippedLoadouts": equipped, "builds": [], "theorycraftBuilds": [], "teams": []
    });
    Ok(AccountExport {
        json: encode(&file, "$")?,
        unsupported_fields: loss,
        warnings: vec![
            "Use Complete overwrite only in an empty workspace to preserve identical copies. The backup uses default settings, unlocked characters and weapons, and no Echo exclusions.".into(),
        ],
    })
}
