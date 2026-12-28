//! Wuthering Tools account backup v11. See docs/core/interchange-formats.md.
//! tools.tsv contains only key/name pairs extracted 2026-12-27 from
//! ryanbenson/wuthering-waves-optimizer@b81e369a8afa52b2b4d21ef4c887b151c6db496d
//! src/{echoes/index,echoes/stats,characters/characters,weapons/weapons}.ts
//! (GPL-3.0, see LICENSE). No external code is used.
use super::{
    AccountExport, Checked, Object, by_name, display_roll, encode, error, object, parse, report,
    take, unique, validate,
};
use crate::{
    EchoItem, GameDataBundle, ResonatorState,
    StatKey::{self, *},
    ValidationCode::*,
    WeaponItem, WosDocument,
    bundle::entities::Entity,
    import::ImportSource,
    patch::shows,
};
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    str::FromStr,
};
use uuid::Uuid;

const STATS: &[(&str, StatKey)] = &[
    ("HP_FLAT", HpFlat),
    ("ATK_FLAT", AtkFlat),
    ("DEF_FLAT", DefFlat),
    ("HP", HpPct),
    ("ATK", AtkPct),
    ("DEF", DefPct),
    ("CritRate", CritRate),
    ("CritDMG", CritDmg),
    ("EnergyRegen", EnergyRegen),
    ("HealingBonus", HealingBonus),
    ("BasicAttackDMGBonus", BasicDmg),
    ("HeavyAttackDMGBonus", HeavyDmg),
    ("ResonanceSkillDMGBonus", SkillDmg),
    ("ResonanceLiberationDMGBonus", LiberationDmg),
    ("Glacio", GlacioDmg),
    ("Fusion", FusionDmg),
    ("Electro", ElectroDmg),
    ("Aero", AeroDmg),
    ("Spectro", SpectroDmg),
    ("Havoc", HavocDmg),
];

fn stat(key: &str, path: &str) -> Checked<StatKey> {
    STATS
        .iter()
        .find(|(k, _)| *k == key)
        .map(|p| p.1)
        .ok_or_else(|| error(InvalidField, path, format!("Unsupported stat {key}")))
}
fn stat_name(key: StatKey) -> Checked<&'static str> {
    STATS
        .iter()
        .find(|p| p.1 == key)
        .map(|p| p.0)
        .ok_or_else(|| error(InvalidField, "key", "Unsupported stat"))
}

// The bundle names both Rover bodies alike. IDs follow RoleBody in the game's roleinfo
// table: MaleM or FemaleM (resource 4.0.8).
const ROVERS: [(&str, u32); 8] = [
    ("RoverAeroFemale", 1408),
    ("RoverAeroMale", 1406),
    ("RoverHavocFemale", 1604),
    ("RoverHavocMale", 1605),
    ("RoverSpectroFemale", 1502),
    ("RoverSpectroMale", 1501),
    ("Roverelectrofemale", 1310),
    ("Roverelectromale", 1309),
];

struct Names<I>(BTreeMap<&'static str, I>);
impl<I: Copy + Eq> Names<I> {
    fn new<'a>(kind: &str, rows: impl Iterator<Item = (I, &'a Entity)> + Clone) -> Self {
        Self(
            include_str!("tools.tsv")
                .lines()
                .filter_map(|line| {
                    let (section, pair) = line.split_once('\t')?;
                    let (key, label) = pair.split_once('\t')?;
                    if section != kind {
                        return None;
                    }
                    let label = match (section, key) {
                        ("echoes", "PhantomNightmareCrownless") => "Nightmare: Crownless",
                        ("echoes", "PhantomNightmareInfernoRider") => "Nightmare: Inferno Rider",
                        ("echoes", "PhantomTwinNovaCollapsarBlade") => "Twin Nova: Collapsar Blade",
                        ("echoes", "PhantomTwinNovaNebulousCannon") => "Twin Nova: Nebulous Cannon",
                        ("echoes", _) => label.strip_prefix("Phantom: ").unwrap_or(label),
                        ("weapons", "Broadblade41") => "Broadblade#41",
                        ("weapons", "Gauntlets21D") => "Gauntlets#21D",
                        ("weapons", "Pistols26") => "Pistols#26",
                        ("weapons", "Rectifier25") => "Rectifier#25",
                        ("weapons", "Sword18") => "Sword#18",
                        ("weapons", "OriginiteTypeI") => "Originite: Type I",
                        ("weapons", "OriginiteTypeII") => "Originite: Type II",
                        ("weapons", "OriginiteTypeIII") => "Originite: Type III",
                        ("weapons", "OriginiteTypeV") => "Originite: Type V",
                        _ => label,
                    };
                    by_name(rows.clone(), label).map(|id| (key, id))
                })
                .collect(),
        )
    }
    fn id(&self, key: &str, path: &str, loss: &mut Vec<String>) -> Option<I> {
        let id = self.0.get(key).copied();
        if id.is_none() {
            loss.push(format!("{path} = {key} (unknown or ambiguous Tools key)"));
        }
        id
    }
    fn key(&self, id: I, path: &str) -> Checked<&'static str> {
        unique(
            self.0
                .iter()
                .filter_map(|(&k, &v)| (id == v && !k.starts_with("Phantom")).then_some(k)),
        )
        .ok_or_else(|| error(UnknownPatchId, path, "No unique Tools key"))
    }
}
struct Catalog {
    echoes: Names<u32>,
    sonatas: Names<u16>,
    resonators: Names<u32>,
    weapons: Names<u32>,
}
impl Catalog {
    fn new(bundle: &GameDataBundle) -> Self {
        let e = &bundle.entities;
        let mut resonators =
            Names::new("resonators", e.resonators.iter().map(|r| (r.id, &r.entity)));
        resonators.0.extend(
            ROVERS
                .into_iter()
                .filter(|(_, id)| e.resonators.iter().any(|r| r.id == *id)),
        );
        Self {
            echoes: Names::new("echoes", e.echoes.iter().map(|r| (r.id, &r.entity))),
            sonatas: Names::new("sonatas", e.sonatas.iter().map(|r| (r.id, &r.entity))),
            resonators,
            weapons: Names::new("weapons", e.weapons.iter().map(|r| (r.id, &r.entity))),
        }
    }
}

fn local_id(id: &str, path: &str) -> Checked<()> {
    if id.trim().is_empty() || id.len() > 128 || id == "null" {
        return Err(error(InvalidInstanceId, path, "Invalid Tools Echo ID"));
    }
    Ok(())
}
// Sliders in the app store some numbers as text.
fn number<T: DeserializeOwned + FromStr>(
    o: &mut Object,
    key: &str,
    path: &str,
) -> Checked<Option<T>> {
    if let Some(Value::String(s)) = o.get(key)
        && let Ok(n) = s.parse()
    {
        o.remove(key);
        return Ok(Some(n));
    }
    take(o, key, path)
}

fn echo(
    mut v: Value,
    path: &str,
    names: &Catalog,
    bundle: &GameDataBundle,
    instance_id: Uuid,
    loss: &mut Vec<String>,
) -> Checked<(String, Option<EchoItem>)> {
    let o = object(&mut v, path)?;
    let id: String = take(o, "echoId", path)?;
    local_id(&id, &format!("{path}.echoId"))?;
    // "Add echo" saves a blank row before the player fills it in.
    if let Some(k) = ["echo", "echoSet", "type", "rank"]
        .into_iter()
        .find(|k| o.get(*k).is_some_and(Value::is_null))
    {
        loss.push(format!("{path}.{k} (unfinished Echo skipped)"));
        return Ok((id, None));
    }
    let echo_id = names.echoes.id(
        &take::<String>(o, "echo", path)?,
        &format!("{path}.echo"),
        loss,
    );
    let sonata_id = names.sonatas.id(
        &take::<String>(o, "echoSet", path)?,
        &format!("{path}.echoSet"),
        loss,
    );
    let missing = |k| error(MissingField, format!("{path}.{k}"), "Missing field");
    let cost: u8 = number(o, "type", path)?.ok_or_else(|| missing("type"))?;
    let rarity: u8 = number(o, "rank", path)?.ok_or_else(|| missing("rank"))?;
    let main: Option<String> = take(o, "stat", path)?;
    let main = main.filter(|s| s != "none");
    let key = main
        .as_deref()
        .map(|s| stat(s, &format!("{path}.stat")))
        .transpose()?;
    if let Some(key) = key
        && !bundle.echo_tables.main_stats.iter().any(|r| {
            r.cost == cost && r.rarity_stars == rarity && r.variable.iter().any(|s| s.key == key)
        })
    {
        return Err(error(
            InvalidMainStat,
            format!("{path}.stat"),
            "Illegal main stat for this cost and rarity",
        ));
    }
    loss.push(match main {
        Some(main) => format!("{path}.stat = {main} (key only, value and level unknown)"),
        None => format!("{path}.stat (not chosen)"),
    });
    let mut rolls = vec![];
    let mut roll_fields = vec![];
    let mut complete = true;
    for i in 1..=5 {
        let k = format!("echoSubStatsType{i}");
        let v = format!("echoSubStatsValue{i}");
        let pair = (
            take::<Option<String>>(o, &k, path)?.filter(|s| s != "none"),
            number::<f64>(o, &v, path)?,
        );
        match pair {
            // Clearing a substat leaves its value behind.
            (None, _) => (),
            (Some(name), Some(value)) if value != 0. => {
                let key = stat(&name, &format!("{path}.{k}"))?;
                if rolls.len() + 1 != i {
                    loss.push(format!("{path}.{k} position"))
                }
                rolls.push(display_roll(key, value));
                roll_fields.push((k, v));
            }
            _ => {
                loss.push(format!("{path}.{v} (not chosen, substats unknown)"));
                complete = false;
            }
        }
    }
    if !complete {
        for (i, roll) in rolls.iter().enumerate() {
            let (k, v) = &roll_fields[i];
            if roll.key.is_main_only() {
                return Err(error(
                    MainOnlyStat,
                    format!("{path}.{k}"),
                    "This stat is restricted to main stats",
                ));
            }
            if rolls[..i].iter().any(|r| r.key == roll.key) {
                return Err(error(
                    DuplicateSubstat,
                    format!("{path}.{k}"),
                    "Duplicate substat type",
                ));
            }
            match bundle
                .echo_tables
                .substats
                .iter()
                .find(|t| t.rarity_stars == rarity && t.key == roll.key)
            {
                None => {
                    return Err(error(
                        MissingPatchData,
                        format!("{path}.{v}"),
                        "No matching table or row in this patch",
                    ));
                }
                Some(t) if !t.values.iter().any(|&v| shows(roll.key, v, roll.value)) => {
                    return Err(error(
                        InvalidStatValue,
                        format!("{path}.{v}"),
                        "Value absent from legal tiers",
                    ));
                }
                Some(_) => {}
            }
        }
    }
    report(o, path, loss);
    let Some(echo_id) = echo_id else {
        return Ok((id, None));
    };
    let item = EchoItem {
        instance_id,
        echo_id,
        sonata_id,
        cost: Some(cost),
        rarity: Some(rarity),
        level: None,
        main_stat: None,
        substats: complete.then_some(rolls),
        fingerprint: None,
        equipped_by: None,
        equipped_slot: None,
        locked: None,
        discarded: None,
    };
    if sonata_id.is_none() {
        item.validate_against_patch(bundle).map_err(|mut errors| {
            for e in &mut errors {
                e.path = format!("{path}.{}", e.path);
            }
            errors
        })?;
        return Ok((id, None));
    }
    Ok((id, Some(item)))
}

type Claims = BTreeMap<String, BTreeSet<(String, u8)>>;
#[derive(Default)]
struct Links {
    // Keep source positions and references even for skipped rows.
    ids: BTreeMap<String, (usize, Option<usize>)>,
    live: Claims,
    placeholders: BTreeSet<(String, u8)>,
    owners: BTreeMap<String, Option<u32>>,
    partial: bool,
}

impl Links {
    fn character(
        &mut self,
        key: &str,
        mut value: Value,
        names: &Catalog,
        doc: &mut WosDocument,
        fresh: &mut impl FnMut() -> Uuid,
        loss: &mut Vec<String>,
    ) -> Checked<()> {
        let path = format!("data.character.characters.{key}");
        let owner = names.resonators.id(key, &path, loss);
        self.partial |= owner.is_none();
        self.owners.insert(key.into(), owner);
        let c = object(&mut value, &path)?;
        if let Some(owner) = owner {
            doc.resonators.push(ResonatorState {
                resonator_id: owner,
                level: None,
                ascension: None,
                resonance_chain: None,
                forte: None,
                inherent_skills: None,
                minor_nodes: None,
            });
        }
        if c.contains_key("weapon")
            && let Some(w) = take::<Option<String>>(c, "weapon", &path)?
            && let Some(weapon_id) = names.weapons.id(&w, &format!("{path}.weapon"), loss)
            && let Some(owner) = owner
        {
            doc.weapons.push(WeaponItem {
                instance_id: fresh(),
                weapon_id,
                level: None,
                ascension: None,
                rank: None,
                equipped_by: Some(Some(owner)),
            });
        }
        let mut slots = if c.contains_key("echoes") {
            take::<Object>(c, "echoes", &path)?
        } else {
            Map::new()
        };
        let mut first = None;
        for i in 0..5 {
            let slot = format!("{path}.echoes.{i}");
            let Some(mut value) = slots.remove(&i.to_string()) else {
                self.partial = true;
                continue;
            };
            let s = object(&mut value, &slot)?;
            let id = if s.contains_key("echoId") {
                take::<Option<String>>(s, "echoId", &slot)?
            } else {
                None
            };
            if s.values().any(|v| !v.is_null()) {
                loss.push(format!("{slot} (inline Echo data unsupported)"));
                self.partial = true;
                if id.is_none() {
                    self.placeholders.insert((key.into(), i));
                    continue;
                }
            }
            if let Some(id) = id {
                let Some(&(_, index)) = self.ids.get(&id) else {
                    loss.push(format!("{slot}.echoId = {id} (deleted Echo)"));
                    continue;
                };
                if i == 0 {
                    first = index.map(|j| &doc.echoes[j])
                }
                self.live.entry(id).or_default().insert((key.into(), i));
            } else if s.contains_key("type") {
                self.placeholders.insert((key.into(), i));
            } else {
                self.partial = true;
            }
        }
        if !slots.is_empty() {
            return Err(error(
                InvalidSlot,
                format!("{path}.echoes"),
                "Expected slots 0 through 4",
            ));
        }
        if let Some(mut main) = c.remove("mainEcho") {
            let p = format!("{path}.mainEcho");
            let m = object(&mut main, &p)?;
            let name: Option<String> = take(m, "echo", &p)?;
            let rank: Option<u8> = number(m, "rank", &p)?;
            let displayed = name
                .as_deref()
                .and_then(|n| names.echoes.id(n, &format!("{p}.echo"), loss));
            let both_absent = name.is_none() && first.is_none();
            if displayed != first.map(|e| e.echo_id)
                || (!both_absent && rank != first.and_then(|e| e.rarity))
            {
                loss.push(format!("{p} disagrees with slot 0, using slot 0"));
            }
            report(m, &p, loss);
        }
        report(c, &path, loss);
        Ok(())
    }

    fn reconcile(
        self,
        equipped: Option<Object>,
        doc: &mut WosDocument,
        loss: &mut Vec<String>,
    ) -> Checked<()> {
        let mut inventory = Claims::new();
        let partial = self.partial || equipped.is_none();
        if partial {
            loss.push("Incomplete equipment views, unclaimed owners unknown".into())
        }
        for (id, mut value) in equipped.unwrap_or_default() {
            let p = format!("data.inventory.equipped.{id}");
            let claims = object(&mut value, &p)?;
            // The app leaves an empty entry behind when it removes an Echo.
            if claims.is_empty() {
                continue;
            }
            if id != "null" && !self.ids.contains_key(&id) {
                loss.push(format!("{p} (deleted Echo)"));
                continue;
            }
            for (key, v) in claims {
                let slot = v.as_u64().filter(|&n| n < 5).ok_or_else(|| {
                    error(
                        InvalidSlot,
                        format!("{p}.{key}"),
                        "Expected slot 0 through 4",
                    )
                })? as u8;
                if !self.owners.contains_key(key) {
                    loss.push(format!("{p}.{key} (deleted character)"));
                    continue;
                }
                let claim = (key.clone(), slot);
                if id == "null" {
                    if !self.placeholders.contains(&claim) && self.owners[key].is_some() {
                        loss.push(format!("{p}.{key} (outdated empty slot {slot})"));
                    }
                } else {
                    inventory.entry(id.clone()).or_default().insert(claim);
                }
            }
        }
        for (id, (source, index)) in self.ids {
            let Some(index) = index else { continue };
            let a = self.live.get(&id);
            let b = inventory.get(&id);
            let e = &mut doc.echoes[index];
            if a.is_none() && b.is_none() {
                if !partial {
                    e.equipped_by = Some(None)
                }
            } else if a == b
                && let Some((key, i)) = a.and_then(|s| unique(s.iter()))
                && let Some(owner) = self.owners[key]
            {
                e.equipped_by = Some(Some(owner));
                e.equipped_slot = Some(i + 1);
            } else {
                loss.push(format!(
                    "data.inventory.echoes[{source}].echoId {id}: ambiguous ownership, character {:?}, inventory {:?}",
                    a.into_iter().flatten().collect::<Vec<_>>(),
                    b.into_iter().flatten().collect::<Vec<_>>()
                ));
            }
        }
        Ok(())
    }
}

/// Supply a fresh client UUID for each observed copy, including weapons.
pub fn import(
    json: &str,
    bundle: &GameDataBundle,
    mut fresh: impl FnMut() -> Uuid,
) -> Checked<ImportSource> {
    let mut root = parse(json, "$")?;
    if root["meta"]["version"] != "11" {
        return Err(error(
            UnsupportedSchemaVersion,
            "meta.version",
            "Expected Wuthering Tools backup version 11",
        ));
    }
    if root["meta"]["source"] != "WutheringTools" {
        return Err(error(
            InvalidField,
            "meta.source",
            "Expected WutheringTools",
        ));
    }
    let mut loss = vec![];
    let root = object(&mut root, "$")?;
    let mut meta: Object = take(root, "meta", "$")?;
    meta.remove("source");
    meta.remove("version");
    report(&meta, "meta", &mut loss);
    let mut data: Object = take(root, "data", "$")?;
    report(root, "$", &mut loss);
    let mut inv = parse(
        &take::<String>(&mut data, "inventory", "data")?,
        "data.inventory",
    )?;
    let mut chars = parse(
        &take::<String>(&mut data, "character", "data")?,
        "data.character",
    )?;
    if let Some(team) = data.get("teamRotations").filter(|v| !v.is_null()) {
        parse(
            team.as_str().ok_or_else(|| {
                error(InvalidField, "data.teamRotations", "Expected encoded JSON")
            })?,
            "data.teamRotations",
        )?;
    }
    report(&data, "data", &mut loss);
    let inv = object(&mut inv, "data.inventory")?;
    let chars = object(&mut chars, "data.character")?;
    let rows: Vec<Value> = take(inv, "echoes", "data.inventory")?;
    let characters: Object = take(chars, "characters", "data.character")?;
    let equipped = if inv.contains_key("equipped") {
        Some(take(inv, "equipped", "data.inventory")?)
    } else {
        None
    };
    report(inv, "data.inventory", &mut loss);
    report(chars, "data.character", &mut loss);
    let mut records = WosDocument {
        schema_version: bundle.required_wos_schema_version,
        patch: bundle.patch.clone(),
        echoes: vec![],
        weapons: vec![],
        resonators: vec![],
    };
    let names = Catalog::new(bundle);
    let mut links = Links::default();
    let mut errors = vec![];
    for (i, row) in rows.into_iter().enumerate() {
        let path = format!("data.inventory.echoes[{i}]");
        let blank = row.get("echo").is_some_and(Value::is_null);
        match echo(row, &path, &names, bundle, fresh(), &mut loss) {
            Ok((id, item)) => {
                let index = item.map(|item| {
                    records.echoes.push(item);
                    records.echoes.len() - 1
                });
                links.partial |= index.is_none() && !blank;
                if links.ids.insert(id, (i, index)).is_some() {
                    errors.extend(error(
                        DuplicateInstanceId,
                        format!("{path}.echoId"),
                        "Repeated Tools ID",
                    ))
                }
            }
            Err(e) => errors.extend(e),
        }
    }
    for (key, c) in characters {
        if let Err(e) = links.character(&key, c, &names, &mut records, &mut fresh, &mut loss) {
            errors.extend(e)
        }
    }
    if !errors.is_empty() {
        return Err(errors);
    }
    links.reconcile(equipped, &mut records, &mut loss)?;
    validate(&records, bundle)?;
    Ok(ImportSource::Observations {
        records,
        unsupported_fields: loss,
    })
}

fn character<'a>(chars: &'a mut Object, key: &str) -> &'a mut Value {
    chars.entry(key).or_insert_with(|| {
        let mut slots = Object::new();
        for i in 0..5 {
            slots.insert(i.to_string(), json!({"type":null}));
        }
        json!({"echoes":slots,"mainEcho":{"echo":null,"rank":5}})
    })
}

/// Only complete inventory cards can be represented. Never guess a missing roll.
pub fn export(doc: &WosDocument, bundle: &GameDataBundle) -> Checked<AccountExport> {
    validate(doc, bundle)?;
    let names = Catalog::new(bundle);
    let mut chars = Object::new();
    let mut loss = vec!["patch".into(), "schemaVersion".into()];
    for (i, r) in doc.resonators.iter().enumerate() {
        let path = format!("resonators[{i}]");
        let key = names
            .resonators
            .key(r.resonator_id, &format!("{path}.resonatorId"))?;
        character(&mut chars, key);
        for (field, present) in [
            ("level", r.level.is_some()),
            ("ascension", r.ascension.is_some()),
            ("resonanceChain", r.resonance_chain.is_some()),
            ("forte", r.forte.is_some()),
            ("inherentSkills", r.inherent_skills.is_some()),
            ("minorNodes", r.minor_nodes.is_some()),
        ] {
            if present {
                loss.push(format!("{path}.{field}"))
            }
        }
    }
    for (i, w) in doc.weapons.iter().enumerate() {
        let path = format!("weapons[{i}]");
        let Some(Some(owner)) = w.equipped_by else {
            loss.push(format!("{path} (no spare weapon inventory)"));
            continue;
        };
        let key = names.resonators.key(owner, &format!("{path}.equippedBy"))?;
        let weapon = names
            .weapons
            .key(w.weapon_id, &format!("{path}.weaponId"))?;
        let c = character(&mut chars, key);
        c["weapon"] = json!(weapon);

        loss.push(format!("{path}.instanceId"));
        for (field, present) in [
            ("level", w.level.is_some()),
            ("ascension", w.ascension.is_some()),
            ("rank", w.rank.is_some()),
        ] {
            if present {
                loss.push(format!("{path}.{field}"))
            }
        }
    }
    let mut rows = vec![];
    let mut equipped = Object::new();
    for (i, e) in doc.echoes.iter().enumerate() {
        let path = format!("echoes[{i}]");
        let (Some(set), Some(cost), Some(rank), Some(main), Some(rolls)) =
            (e.sonata_id, e.cost, e.rarity, e.main_stat, &e.substats)
        else {
            loss.push(format!("{path} (incomplete inventory card)"));
            continue;
        };
        let name = names.echoes.key(e.echo_id, &format!("{path}.echoId"))?;
        let set = names.sonatas.key(set, &format!("{path}.sonataId"))?;
        let id = e.instance_id.to_string();
        let mut row = json!({"echo":name,"type":cost,"rank":rank,"stat":stat_name(main.key)?,"echoId":id,"echoSet":set});
        for n in 1..=5 {
            let roll = rolls.get(n - 1);
            row[format!("echoSubStatsType{n}")] =
                json!(roll.map(|r| stat_name(r.key)).transpose()?);
            row[format!("echoSubStatsValue{n}")] =
                json!(roll.map(|r| (r.value * 10.0).round() / 10.0));
        }
        rows.push(row);
        loss.push(format!("{path}.mainStat.value"));
        for (field, present) in [
            ("level", e.level.is_some()),
            ("fingerprint", e.fingerprint.is_some()),
            ("locked", e.locked.is_some()),
            ("discarded", e.discarded.is_some()),
        ] {
            if present {
                loss.push(format!("{path}.{field}"))
            }
        }
        match (e.equipped_by, e.equipped_slot) {
            (Some(Some(owner)), Some(slot)) => {
                let key = names.resonators.key(owner, &format!("{path}.equippedBy"))?;
                let c = character(&mut chars, key);
                c["echoes"][(slot - 1).to_string()] = json!({"type":null,"echoId":id});
                if slot == 1 {
                    c["mainEcho"] = json!({"echo":name,"rank":rank})
                }

                equipped.insert(id, json!({(key):slot-1}));
            }
            (Some(None), _) => (),
            _ => loss.push(format!(
                "{path}.equippedBy (unknown owner or slot, exported unequipped)"
            )),
        }
    }
    let character =
        json!({"activeCharacter":chars.keys().next(),"favoriteCharacters":[],"characters":chars});
    let inventory =
        json!({"echoes":rows,"equipped":equipped,"echoPresets":[],"equippedPresets":{}});
    let backup = json!({
        "meta": {"source": "WutheringTools", "version": "11"},
        "data": {
            "character": encode(&character, "data.character")?,
            "inventory": encode(&inventory, "data.inventory")?,
            "teamRotations": null
        }
    });
    let warning = "Restoring this backup replaces the entire Wuthering Tools workspace. Use a new, empty workspace.";
    Ok(AccountExport {
        json: encode(&backup, "$")?,
        warnings: vec![warning.into()],
        unsupported_fields: loss,
    })
}
