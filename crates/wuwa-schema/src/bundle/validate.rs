use super::{
    GameDataBundle,
    convene::PoolItem,
    effects::{
        Activation, CombatEffect, DamageScope, EffectKind, EffectSource, EffectTarget, EffectValue,
    },
    entities::{Acquisition, Entities, Entity, Hit, HitKind, PassiveUnit, Weapon, WeaponType},
    resonator_defaults::DefaultScore,
    scenarios::HitReference,
    upgrade_costs::UpgradeTarget,
};
use crate::{StatKey, WOS_SCHEMA_VERSION, validation::echo_limits};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    hash::Hash,
};

#[derive(Debug, PartialEq, Eq)]
pub enum BundleError {
    UnsupportedSchema(u32),
    Duplicate(&'static str),
    MissingReference(&'static str),
    Invalid(&'static str),
}

use BundleError::*;

fn unique<T: Eq + Hash>(
    field: &'static str,
    values: impl IntoIterator<Item = T>,
) -> Result<HashSet<T>, BundleError> {
    let mut seen = HashSet::new();
    for value in values {
        if !seen.insert(value) {
            return Err(Duplicate(field));
        }
    }
    Ok(seen)
}

fn require(exists: bool, field: &'static str) -> Result<(), BundleError> {
    if !exists {
        return Err(MissingReference(field));
    }
    Ok(())
}

pub fn parse_bundle(json: &str) -> Result<GameDataBundle, BundleError> {
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Header {
        required_wos_schema_version: u32,
    }

    let header: Header = serde_json::from_str(json).map_err(|_| Invalid("bundle header"))?;
    check_version(header.required_wos_schema_version)?;
    let bundle = serde_json::from_str(json).map_err(|_| Invalid("bundle JSON"))?;
    validate_bundle(&bundle)?;
    Ok(bundle)
}

fn check_version(version: u32) -> Result<(), BundleError> {
    if version != WOS_SCHEMA_VERSION {
        return Err(UnsupportedSchema(version));
    }
    Ok(())
}

fn validate_names(names: &BTreeMap<String, String>) -> Result<(), BundleError> {
    if names.is_empty() || names.values().any(|name| name.trim().is_empty()) {
        return Err(Invalid("names"));
    }
    Ok(())
}

// Convex looks up entities by slug alone, so slugs are unique across kinds.
fn validate_entities<'a>(entities: impl Iterator<Item = &'a Entity>) -> Result<(), BundleError> {
    let mut slugs = HashSet::new();
    for entity in entities {
        if entity.slug.trim().is_empty() {
            return Err(Invalid("slug"));
        }
        if !slugs.insert(&entity.slug) {
            return Err(Duplicate("slug"));
        }
        validate_names(&entity.names)?;
    }
    Ok(())
}

fn validate_hit_id(id: u64) -> Result<(), BundleError> {
    if id > (1 << 53) - 1 {
        return Err(Invalid("hit ID"));
    }
    Ok(())
}

fn validate_hits(hits: &[Hit]) -> Result<(), BundleError> {
    unique("hit", hits.iter().map(|h| h.id))?;
    for hit in hits {
        validate_hit_id(hit.id)?;
        if hit.levels.is_empty() {
            return Err(Invalid("hit levels"));
        }
    }
    Ok(())
}

pub fn validate_bundle(bundle: &GameDataBundle) -> Result<(), BundleError> {
    check_version(bundle.required_wos_schema_version)?;
    if bundle.patch.trim().is_empty() {
        return Err(Invalid("patch"));
    }
    let e = &bundle.entities;
    let resonators = unique("resonator", e.resonators.iter().map(|r| r.id))?;
    let weapons = unique("weapon", e.weapons.iter().map(|w| w.id))?;
    let sonatas = unique("sonata", e.sonatas.iter().map(|s| s.id))?;
    let items = unique("item", e.items.iter().map(|i| i.id))?;
    unique("echo", e.echoes.iter().map(|e| e.id))?;
    validate_entities(
        (e.resonators.iter().map(|r| &r.entity))
            .chain(e.weapons.iter().map(|w| &w.entity))
            .chain(e.echoes.iter().map(|e| &e.entity))
            .chain(e.sonatas.iter().map(|s| &s.entity))
            .chain(e.items.iter().map(|i| &i.entity)),
    )?;
    for r in &e.resonators {
        validate_hits(&r.hits)?;
        if r.levels.is_empty() {
            return Err(Invalid("resonator levels"));
        }
        unique(
            "resonator level",
            r.levels.iter().map(|l| (l.level, l.ascension)),
        )?;
    }
    for w in &e.weapons {
        if w.levels.is_empty() {
            return Err(Invalid("weapon levels"));
        }
        unique(
            "weapon level",
            w.levels.iter().map(|l| (l.level, l.ascension)),
        )?;
    }
    for item in &e.items {
        if let Acquisition::Free { reason } = &item.acquisition
            && reason.trim().is_empty()
        {
            return Err(Invalid("free reason"));
        }
    }
    for echo in &e.echoes {
        for phantom in &echo.phantoms {
            validate_names(&phantom.names)?;
        }
        for (&rarity, hits) in &echo.hits_by_rarity {
            if echo_limits(rarity).is_none() {
                return Err(Invalid("echo hit rarity"));
            }
            validate_hits(hits)?;
        }
        if !matches!(echo.cost, 1 | 3 | 4) {
            return Err(Invalid("echo cost"));
        }
        for id in unique("allowed sonata", &echo.sonata_ids)? {
            require(sonatas.contains(id), "echo sonata")?;
        }
    }
    for sonata in &e.sonatas {
        unique("piece threshold", &sonata.piece_thresholds)?;
        if sonata.piece_thresholds.is_empty()
            || sonata
                .piece_thresholds
                .iter()
                .any(|n| !matches!(n, 1 | 2 | 3 | 5))
        {
            return Err(Invalid("piece threshold"));
        }
    }
    validate_echo_tables(&bundle.echo_tables)?;

    let costs = &bundle.upgrade_costs;
    unique("upgrade step", costs.steps.iter().map(|step| step.target))?;
    for step in &costs.steps {
        use UpgradeTarget::*;
        match step.target {
            MinorNode {
                node_index: 8.., ..
            }
            | InherentSkill {
                skill_index: 2.., ..
            } => {
                return Err(MissingReference("upgrade node"));
            }
            WeaponLevel { weapon_id, .. } | WeaponAscension { weapon_id, .. } => {
                require(weapons.contains(&weapon_id), "upgrade weapon")?
            }
            ResonatorLevel { resonator_id, .. }
            | ResonatorAscension { resonator_id, .. }
            | Forte { resonator_id, .. }
            | MinorNode { resonator_id, .. }
            | InherentSkill { resonator_id, .. } => {
                require(resonators.contains(&resonator_id), "upgrade resonator")?
            }
        }
        for id in unique("step material", step.materials.iter().map(|m| m.item_id))? {
            require(items.contains(&id), "upgrade material")?;
        }
    }
    for id in unique("EXP item", costs.exp_items.iter().map(|i| i.item_id))? {
        require(items.contains(&id), "EXP item")?;
    }
    if costs.exp_items.iter().any(|i| i.exp_per_item == 0) {
        return Err(Invalid("EXP per item"));
    }
    let mut recipes = HashMap::new();
    for r in &costs.synthesis {
        if r.input_count_per_output == 0 {
            return Err(Invalid("synthesis input count"));
        }
        if recipes.insert(r.input_item_id, r.output_item_id).is_some() {
            return Err(Duplicate("synthesis input"));
        }
        require(
            items.contains(&r.input_item_id) && items.contains(&r.output_item_id),
            "synthesis item",
        )?;
    }

    for &input in recipes.keys() {
        let mut path = HashSet::new();
        let mut item = input;
        while let Some(&next) = recipes.get(&item) {
            if !path.insert(item) {
                return Err(Invalid("synthesis cycle"));
            }
            item = next;
        }
    }
    unique("activity", bundle.yields.iter().map(|y| y.activity_id))?;
    for activity in &bundle.yields {
        unique("drop", activity.drops.iter().map(|d| d.item_id))?;
        if activity.waveplates_per_run == 0 {
            return Err(Invalid("activity cost"));
        }
        if !activity.valid_sample() {
            return Err(Invalid("yield sample"));
        }
        if activity.drops.is_empty() {
            return Err(Invalid("activity drops"));
        }
        for drop in &activity.drops {
            require(items.contains(&drop.item_id), "yield item")?;
            if drop.source.trim().is_empty() {
                return Err(Invalid("yield source"));
            }
            if !drop.expected_quantity_per_run.is_finite() || drop.expected_quantity_per_run <= 0.0
            {
                return Err(Invalid("yield quantity"));
            }
        }
    }

    let c = &bundle.convene;
    unique("pool", c.pools.iter().map(|p| p.card_pool_type))?;
    unique("server", c.servers.iter().map(|s| &s.server_id))?;
    for (kind, id) in unique(
        "standard five star",
        c.standard_five_stars
            .iter()
            .map(|s| (s.kind, s.resource_id)),
    )? {
        let ids = match kind {
            PoolItem::Resonator => &resonators,
            PoolItem::Weapon => &weapons,
        };
        require(ids.contains(&id), "standard five star")?;
    }

    validate_scenarios(bundle, &resonators, &sonatas)
}

fn validate_echo_tables(t: &super::echo_tables::EchoTables) -> Result<(), BundleError> {
    unique(
        "main stat curve",
        t.main_stats
            .iter()
            .map(|m| (m.cost, m.rarity_stars, m.level)),
    )?;
    unique("echo costs", t.costs.iter().map(|c| c.rarity_stars))?;
    for c in &t.costs {
        let Some((cap, slots)) = echo_limits(c.rarity_stars) else {
            return Err(Invalid("echo cost rarity"));
        };
        if c.exp_per_level.len() != usize::from(cap) || c.exp_per_level.contains(&0) {
            return Err(Invalid("echo EXP"));
        }
        if !c
            .slot_unlock_levels
            .iter()
            .copied()
            .eq((1..=slots).map(|n| n * 5))
        {
            return Err(Invalid("slot unlock levels"));
        }
    }
    for m in &t.main_stats {
        let fixed = match m.cost {
            1 => StatKey::HpFlat,
            3 | 4 => StatKey::AtkFlat,
            _ => return Err(Invalid("main stat cost")),
        };
        if echo_limits(m.rarity_stars).is_none_or(|(cap, _)| m.level > cap) {
            return Err(Invalid("main stat level"));
        }
        if m.fixed.key != fixed {
            return Err(Invalid("fixed main stat"));
        }
        if m.variable.is_empty()
            || (m.variable.iter().chain([&m.fixed])).any(|s| !s.value.is_finite() || s.value <= 0.0)
        {
            return Err(Invalid("main stat values"));
        }
        unique("variable main stat", m.variable.iter().map(|s| s.key))?;
    }
    unique(
        "substat",
        t.substats.iter().map(|s| (s.rarity_stars, s.key)),
    )?;
    for s in &t.substats {
        if echo_limits(s.rarity_stars).is_none_or(|(_, slots)| slots == 0) {
            return Err(Invalid("substat rarity"));
        }
        if s.key.is_main_only() {
            return Err(Invalid("substat key"));
        }
        if s.values.is_empty()
            || s.values.iter().any(|v| !v.is_finite() || *v <= 0.0)
            || s.values.windows(2).any(|p| p[0] >= p[1])
        {
            return Err(Invalid("tier values"));
        }
        if let Some(odds) = &s.odds {
            if odds.source.trim().is_empty() {
                return Err(Invalid("tier source"));
            }
            if odds.weights.len() != s.values.len()
                || odds
                    .weights
                    .iter()
                    .any(|w| !w.is_finite() || !(0.0..=1.0).contains(w))
                || (odds.weights.iter().sum::<f64>() - 1.0).abs() > 1e-9
            {
                return Err(Invalid("tier weights"));
            }
        }
    }
    Ok(())
}

fn validate_scenarios(
    bundle: &GameDataBundle,
    resonators: &HashSet<u32>,
    sonatas: &HashSet<u16>,
) -> Result<(), BundleError> {
    let effects = validate_effects(&bundle.entities)?;
    let combat = &bundle.combat_constants;
    unique("combat table", combat.tables.iter().map(|t| t.mechanic))?;
    let enemies = unique("enemy", combat.enemies.iter().map(|e| &e.id))?;
    if combat.enemies.iter().any(|e| e.resistances_pct.len() != 6) {
        return Err(Invalid("enemy resistances"));
    }
    unique("scenario", bundle.scenarios.iter().map(|s| &s.id))?;
    for s in &bundle.scenarios {
        require(enemies.contains(&s.enemy_id), "scenario enemy")?;
        if !s.duration_seconds.is_finite() || s.duration_seconds <= 0.0 {
            return Err(Invalid("scenario duration"));
        }
        if s.resonator_ids.is_empty() {
            return Err(Invalid("scenario team"));
        }
        for id in unique("team member", &s.resonator_ids)? {
            require(resonators.contains(id), "scenario resonator")?;
        }
        if s.hits.is_empty() {
            return Err(Invalid("scenario hits"));
        }
        for hit in &s.hits {
            require(s.resonator_ids.contains(&hit.resonator_id), "scenario hit")?;
            let exists = match hit.hit {
                HitReference::Resonator { hit_id } => {
                    validate_hit_id(hit_id)?;
                    bundle.entities.resonators.iter().any(|r| {
                        r.id == hit.resonator_id
                            && r.hits
                                .iter()
                                .any(|h| h.id == hit_id && matches!(h.kind, HitKind::Damage { .. }))
                    })
                }
                HitReference::MainEcho { echo_id, index } => {
                    bundle.entities.echoes.iter().any(|e| {
                        e.id == echo_id
                            && e.hits_by_rarity.values().any(|hits| {
                                hits.get(index as usize)
                                    .is_some_and(|h| matches!(h.kind, HitKind::Damage { .. }))
                            })
                    })
                }
            };
            require(exists, "scenario hit")?;
            let mut seen = HashSet::new();
            for buff in &hit.active_buffs {
                let entry = effects
                    .get(buff.effect_id.as_str())
                    .ok_or(MissingReference("activeBuffs.effectId"))?;
                require(
                    s.resonator_ids.contains(&buff.provider_resonator_id)
                        && entry
                            .owner
                            .is_none_or(|id| id == buff.provider_resonator_id),
                    "activeBuffs.providerResonatorId",
                )?;
                if !seen.insert((&buff.effect_id, buff.provider_resonator_id)) {
                    return Err(Duplicate("activeBuffs.effectId and providerResonatorId"));
                }
                let own_hit = buff.provider_resonator_id == hit.resonator_id;
                if own_hit && entry.effect.target == EffectTarget::Incoming {
                    return Err(Invalid("activeBuffs.incoming"));
                }
                // A teammate's hit can carry a self buff only for an extra hit it triggers.
                if !own_hit
                    && entry.effect.target == EffectTarget::Wearer
                    && !hit.active_buffs.iter().any(|b| {
                        b.provider_resonator_id == buff.provider_resonator_id
                            && b.stacks > 0
                            && effects.get(b.effect_id.as_str()).is_some_and(|e| {
                                e.effect.target != EffectTarget::Wearer
                                    && matches!(e.effect.effect, EffectKind::ExtraHits { .. })
                            })
                    })
                {
                    return Err(Invalid("activeBuffs.self"));
                }
                if let Some(kind) = entry.weapon_type {
                    if !bundle
                        .entities
                        .resonators
                        .iter()
                        .any(|r| r.id == buff.provider_resonator_id && r.weapon_type == kind)
                    {
                        return Err(Invalid("activeBuffs.weaponType"));
                    }
                    if !buff
                        .provider_weapon_rank
                        .map_or(own_hit, |rank| (1..=5).contains(&rank))
                    {
                        return Err(Invalid("activeBuffs.providerWeaponRank"));
                    }
                } else if buff.provider_weapon_rank.is_some() {
                    return Err(Invalid("activeBuffs.providerWeaponRank"));
                }
                if matches!(entry.effect.activation, Activation::Always {})
                    || buff.stacks > entry.max_stacks
                {
                    return Err(Invalid("activeBuffs.stacks"));
                }
                if buff
                    .without_inherent_skill
                    .is_some_and(|l| !(1..=2).contains(&l.node) || l.stacks >= buff.stacks)
                {
                    return Err(Invalid("activeBuffs.withoutInherentSkill"));
                }
            }
            if hit.count == 0 {
                return Err(Invalid("hit count"));
            }
        }
    }
    unique(
        "default",
        bundle.resonator_defaults.iter().map(|d| d.resonator_id),
    )?;
    for d in &bundle.resonator_defaults {
        require(
            bundle
                .scenarios
                .iter()
                .any(|s| s.id == d.scenario_id && s.resonator_ids.contains(&d.resonator_id)),
            "default scenario member",
        )?;
        if let DefaultScore::StatWeights { weights } = &d.score
            && weights
                .keys()
                .any(|k| matches!(k, StatKey::HpPct | StatKey::AtkPct | StatKey::DefPct))
        {
            return Err(Invalid("final stat weights"));
        }
        if let Some(id) = d.required_sonata_id {
            require(sonatas.contains(&id), "default sonata")?;
        }
    }
    Ok(())
}

struct IndexedEffect<'a> {
    effect: &'a CombatEffect,
    owner: Option<u32>,
    weapon_type: Option<WeaponType>,
    max_stacks: u16,
}

type EffectIndex<'a> = HashMap<&'a str, IndexedEffect<'a>>;

fn validate_effects<'a>(e: &'a Entities) -> Result<EffectIndex<'a>, BundleError> {
    use EffectSource::{InherentSkill, Kit, MainSlot, Outro, ResonanceChain, Sonata};
    let mut index = HashMap::new();
    let mut register =
        |effect: &'a CombatEffect, owner: Option<u32>, hits: &[Hit], weapon: Option<&Weapon>| {
            validate_effect(effect, hits, weapon)?;
            let mut max_stacks = effect.max_stacks;
            if let Some(limits) = &effect.max_stacks_by_node {
                let mut previous_node = 0;
                for limit in limits {
                    if owner.is_none()
                        || limit.node <= previous_node
                        || limit.node > 6
                        || limit.max_stacks <= max_stacks
                    {
                        return Err(Invalid("effects.maxStacksByNode"));
                    }
                    previous_node = limit.node;
                    max_stacks = limit.max_stacks;
                }
                if limits.is_empty() {
                    return Err(Invalid("effects.maxStacksByNode"));
                }
            }
            let entry = IndexedEffect {
                effect,
                owner,
                weapon_type: weapon.map(|w| w.weapon_type),
                max_stacks,
            };
            if index.insert(effect.id.as_str(), entry).is_some() {
                return Err(Duplicate("effects.id"));
            }
            Ok(())
        };
    for r in &e.resonators {
        for effect in &r.entity.effects {
            if !matches!(
                effect.source,
                ResonanceChain { node: 1..=6 } | InherentSkill { node: 1..=2 } | Kit {} | Outro {}
            ) {
                return Err(Invalid("resonators.effects.source"));
            }
            register(effect, Some(r.id), &r.hits, None)?;
        }
    }
    for w in &e.weapons {
        for effect in &w.entity.effects {
            if !matches!(effect.source, EffectSource::Weapon {}) {
                return Err(Invalid("weapons.effects.source"));
            }
            register(effect, None, &[], Some(w))?;
        }
    }
    for s in &e.sonatas {
        for effect in &s.entity.effects {
            if !matches!(effect.source, Sonata { pieces } if s.piece_thresholds.contains(&pieces)) {
                return Err(Invalid("sonatas.effects.source.pieces"));
            }
            register(effect, None, &[], None)?;
        }
    }
    for echo in &e.echoes {
        for effect in &echo.entity.effects {
            if !matches!(effect.source, MainSlot {}) {
                return Err(Invalid("echoes.effects.source"));
            }
            let mut rarities = echo.hits_by_rarity.values();
            let hits = rarities.next().map_or(&[][..], Vec::as_slice);
            register(effect, None, hits, None)?;
            for hits in rarities {
                validate_effect(effect, hits, None)?;
            }
        }
    }
    if e.items.iter().any(|i| !i.entity.effects.is_empty()) {
        return Err(Invalid("items.effects"));
    }
    Ok(index)
}

fn validate_effect(
    effect: &CombatEffect,
    hits: &[Hit],
    weapon: Option<&Weapon>,
) -> Result<(), BundleError> {
    use EffectKind::*;
    if effect.id.trim().is_empty() || effect.label.trim().is_empty() {
        return Err(Invalid("effects.id or label"));
    }
    if effect.max_stacks == 0 {
        return Err(Invalid("effects.maxStacks"));
    }
    let extra_hits = matches!(effect.effect, ExtraHits { .. });
    if matches!(effect.activation, Activation::Always {})
        && (extra_hits || effect.max_stacks > 1 || effect.max_stacks_by_node.is_some())
    {
        return Err(Invalid("effects.activation.always"));
    }
    if let Activation::Conditional {
        condition,
        default_stacks,
    } = &effect.activation
    {
        if condition.trim().is_empty() {
            return Err(Invalid("effects.activation.condition"));
        }
        if *default_stacks > effect.max_stacks
            || (*default_stacks > 0
                && (extra_hits
                    || matches!(effect.target, EffectTarget::Incoming | EffectTarget::Active)))
        {
            return Err(Invalid("effects.activation.defaultStacks"));
        }
    }
    let check_hits = |ids: &[u64]| {
        if ids.is_empty() || (!extra_hits && effect.target != EffectTarget::Wearer) {
            return Err(Invalid("effects.hitIds"));
        }
        for id in unique("effects.hitIds", ids)? {
            validate_hit_id(*id)?;
            require(
                hits.iter()
                    .any(|h| h.id == *id && matches!(h.kind, HitKind::Damage { .. })),
                "effects.damage hit",
            )?;
        }
        Ok(())
    };
    let check_value = |amount: &EffectValue, unit| match (amount, weapon) {
        (EffectValue::Fixed { value }, None) if value.is_finite() => Ok(()),
        (EffectValue::Passive { index }, Some(w)) => {
            for rank in &w.passive_values_by_rank {
                let value = rank
                    .get(usize::from(*index))
                    .ok_or(MissingReference("effects.passive.index"))?;
                if value.unit != unit || !value.value.is_finite() {
                    return Err(Invalid("effects.passive.value or unit"));
                }
            }
            Ok(())
        }
        _ => Err(Invalid("effects.amount")),
    };
    match &effect.effect {
        StatBonus { stat, amount } => {
            let unit = match stat {
                StatKey::AtkFlat | StatKey::HpFlat | StatKey::DefFlat => PassiveUnit::Number,
                _ => PassiveUnit::Pct,
            };
            check_value(amount, unit)?;
        }
        DamageBonus { scope, amount_pct }
        | Deepen { scope, amount_pct }
        | DefIgnore { scope, amount_pct } => {
            if let DamageScope::Hits { hit_ids } = scope {
                check_hits(hit_ids)?;
            }
            check_value(amount_pct, PassiveUnit::Pct)?;
        }
        MultiplierIncrease {
            hit_ids,
            amount_pct,
        }
        | CritDmg {
            hit_ids,
            amount_pct,
        } => {
            check_hits(hit_ids)?;
            if !amount_pct.is_finite() {
                return Err(Invalid("effects.amountPct"));
            }
        }
        CritOverflow {
            threshold_pct,
            step_pct,
            crit_dmg_per_step_pct,
            cap_pct,
        } => {
            if weapon.is_some()
                || !threshold_pct.is_finite()
                || *threshold_pct < 0.0
                || [step_pct, crit_dmg_per_step_pct, cap_pct]
                    .iter()
                    .any(|v| !v.is_finite() || **v <= 0.0)
            {
                return Err(Invalid("effects.crit_overflow"));
            }
        }
        ExtraHits {
            hit_id,
            count,
            damage_reduction_pct,
        } => {
            check_hits(&[*hit_id])?;
            if *count == 0 || !(0.0..=100.0).contains(damage_reduction_pct) {
                return Err(Invalid("effects.extra_hits"));
            }
        }
        Unsupported { text, reason } => {
            if text.trim().is_empty() || reason.trim().is_empty() {
                return Err(Invalid("effects.unsupported"));
            }
        }
    }
    Ok(())
}
