use super::{Frame, Label, Path, Value};
use sha2::{Digest, Sha256};
use std::sync::LazyLock;
use wuwakit_schema::{
    GameDataBundle, ScannerManifest,
    manifest::{
        EntityKind::{self, *},
        IconHash,
    },
};
use wuwakit_vision::{
    anchors::EchoBag,
    icons::Owner,
    manifest::{Manifest, Template},
};

fn sha(bytes: &[u8]) -> String {
    use std::fmt::Write;
    Sha256::digest(bytes)
        .iter()
        .fold(String::new(), |mut s, b| {
            write!(s, "{b:02x}").unwrap();
            s
        })
}

static ROWS: LazyLock<Vec<Template>> =
    LazyLock::new(|| serde_json::from_str(include_str!("panel-hashes.json")).unwrap());

// Published IconBig hashes and the progression rows used by the weapon stills.
const WEAPONS: [(u32, &str, u8, u8, u8, &str); 3] = [
    (21050024, "Variation", 4, 4, 70, "b4b54b5ab26d6922"),
    (21050084, "Fusion Accretion", 4, 0, 20, "b595522a696c6bb2"),
    (21050015, "Cosmic Ripples", 5, 5, 80, "b5d64aab92656949"),
];

// Icon references plus the Echo Bag subset of the 4.0.8-3 catalog and roll tables.
pub(super) static BUNDLE: LazyLock<GameDataBundle> = LazyLock::new(|| {
    if let Some(dir) = std::env::var_os("SCANNER_DIST") {
        let json = std::fs::read_to_string(Path::new(&dir).join("game-data.json")).unwrap();
        return wuwakit_schema::parse_bundle(&json).unwrap();
    }
    let mut b: GameDataBundle =
        serde_json::from_str(include_str!("../../../../tests/golden/bundle/valid.json")).unwrap();
    let e = &mut b.entities;
    for t in ROWS.iter() {
        let id = t.base_id;
        match t.kind {
            Echo => {
                let mut x = e.echoes[0].clone();
                x.id = id;
                let art = ROWS.iter().filter(|r| (r.kind, r.base_id) == (Echo, id));
                x.phantoms = vec![x.phantoms[0].clone(); art.count() - 1];
                e.echoes.push(x);
            }
            Sonata => {
                let mut x = e.sonatas[0].clone();
                x.id = id.try_into().unwrap();
                e.sonatas.push(x);
            }
            Resonator => {
                use wuwakit_schema::bundle::entities::Element::*;
                let mut x = e.resonators[0].clone();
                x.id = id;
                if let Some(element) = match id {
                    1309 | 1310 => Some(Electro),
                    1406 | 1408 => Some(Aero),
                    1501 | 1502 => Some(Spectro),
                    1604 | 1605 => Some(Havoc),
                    _ => None,
                } {
                    x.entity.slug = format!("rover-{id}");
                    x.element = element;
                }
                e.resonators.push(x);
            }
            _ => unreachable!(),
        }
    }
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct BagData {
        echoes: Vec<(u32, String, u8, Vec<u16>)>,
        main_stats: Vec<wuwakit_schema::bundle::echo_tables::MainStats>,
        substats: Vec<wuwakit_schema::bundle::echo_tables::SubstatTiers>,
    }
    let data: BagData = serde_json::from_str(include_str!("echo-bag.json")).unwrap();
    for (id, name, cost, sonatas) in data.echoes {
        let echo = e.echoes.iter_mut().find(|x| x.id == id).unwrap();
        echo.entity.names.insert("en".into(), name);
        echo.cost = cost;
        echo.sonata_ids = sonatas;
    }
    use wuwakit_schema::bundle::entities::WeaponType::Rectifier;
    for r in &mut e.resonators {
        if matches!(r.id, 1211 | 1503) {
            r.weapon_type = Rectifier;
        }
    }
    for (id, name, rarity, ascension, cap, _) in WEAPONS {
        let mut weapon = e.weapons[0].clone();
        weapon.id = id;
        weapon.entity.names.insert("en".into(), name.into());
        weapon.weapon_type = Rectifier;
        weapon.rarity_stars = rarity;
        weapon.levels[0].ascension = ascension;
        weapon.levels[0].level = cap;
        if ascension == 0 {
            let mut first = weapon.levels[0].clone();
            first.level = 1;
            weapon.levels.push(first);
        }
        e.weapons.push(weapon);
    }
    b.echo_tables.main_stats = data.main_stats;
    b.echo_tables.substats = data.substats;
    b
});

fn load(omit: Option<(EntityKind, u32)>) -> Manifest {
    let rows: Vec<_> = ROWS
        .iter()
        .filter(|t| Some((t.kind, t.base_id)) != omit)
        .collect();
    let mut data: ScannerManifest =
        serde_json::from_str(include_str!("../../../../tests/golden/manifest/valid.json")).unwrap();
    data.game_version = BUNDLE.patch.clone();
    data.legal_rolls.main_stats = BUNDLE.echo_tables.main_stats.clone();
    data.legal_rolls.substats = BUNDLE.echo_tables.substats.clone();
    data.icon_hashes = rows
        .iter()
        .map(|t| IconHash {
            kind: t.kind,
            base_id: t.base_id,
            hash: t.hash.clone(),
        })
        .collect();
    data.icon_hashes
        .extend(WEAPONS.map(|(base_id, _, _, _, _, hash)| IconHash {
            kind: Weapon,
            base_id,
            hash: hash.into(),
        }));
    // A second weapon shares Variation's art, as some four-star pairs do.
    data.icon_hashes.push(IconHash {
        kind: Weapon,
        base_id: 21050084,
        hash: WEAPONS[0].5.into(),
    });
    let bytes = serde_json::to_vec(&rows).unwrap();
    data.template_bundle.as_mut().unwrap().sha256 = sha(&bytes);
    let json = serde_json::to_string(&data).unwrap();
    let mut active = None;
    Manifest::install(
        &mut active,
        &json,
        &sha(json.as_bytes()),
        &BUNDLE,
        Some(&bytes),
    )
    .unwrap();
    active.unwrap()
}

pub(super) static ACTIVE: LazyLock<Manifest> = LazyLock::new(|| {
    let Some(dir) = std::env::var_os("SCANNER_DIST") else {
        return load(None);
    };
    let dir = Path::new(&dir);
    let read = |name| std::fs::read_to_string(dir.join(name)).unwrap();
    let json = read("scanner-manifest.json");
    let templates = read("panel-hashes.json");
    let mut active = None;
    Manifest::install(
        &mut active,
        &json,
        &sha(json.as_bytes()),
        &BUNDLE,
        Some(templates.as_bytes()),
    )
    .unwrap();
    active.unwrap()
});

#[test]
fn bad_update_preserves_last_good_patch() {
    let baseline = load(None);
    let expected = baseline.data().clone();
    let json = serde_json::to_string(&expected).unwrap();
    let mut active = Some(baseline);
    let bytes = serde_json::to_vec(&*ROWS).unwrap();
    let partial: Vec<_> = ROWS
        .iter()
        .filter(|t| (t.kind, t.base_id) != (ROWS[0].kind, ROWS[0].base_id))
        .collect();
    let partial = serde_json::to_vec(&partial).unwrap();
    // Crownless keeps only its Phantom.
    let phantom: Vec<_> = ROWS
        .iter()
        .filter(|t| t.hash != "95748bca6d6e8954")
        .collect();
    assert_eq!(phantom.len(), ROWS.len() - 1);
    let phantom = serde_json::to_vec(&phantom).unwrap();
    for (input, digest, templates) in [
        (json.clone(), "0".repeat(64), bytes.as_slice()),
        (json.clone(), sha(json.as_bytes()), &[][..]),
        (
            json.replace(&sha(&bytes), &sha(&partial)),
            String::new(),
            &partial,
        ),
        (
            json.replace(&sha(&bytes), &sha(&phantom)),
            String::new(),
            &phantom,
        ),
        (json.replace("dct", "unknown"), String::new(), &bytes),
        (
            json.replace("\"version\":1", "\"version\":2"),
            String::new(),
            &bytes,
        ),
        (
            json.replace("\"gameVersion\":\"test\"", "\"gameVersion\":\"other\""),
            String::new(),
            &bytes,
        ),
    ] {
        let digest = if digest.is_empty() {
            sha(input.as_bytes())
        } else {
            digest
        };
        assert!(Manifest::install(&mut active, &input, &digest, &BUNDLE, Some(templates)).is_err());
        assert_eq!(active.as_ref().unwrap().data(), &expected);
    }
}

pub(super) fn id(name: &str) -> u32 {
    match name {
        "Aero Predator" => 390070071,
        "Boomie Zoomie" => 6000232,
        "Calamity Effigy" => 6000221,
        "Carapace" => 6000046,
        "Chop Chop" => 6000079,
        "Fallacy of No Return" => 6000060,
        "Geospider S4" => 6000177,
        "Ibar V2: Blast" => 6000242,
        "Iron Roar: Fractured" => 6000240,
        "Ironhoof" => 6000183,
        "Kernel Puppet: Worry" => 6000208,
        "Mirabelle MBD-01: Fractured" => 6000246,
        "Scavenging Miner: Fractured" => 6000229,
        "The False Sovereign" => 6000121,
        "Thousand-Puppet Pavilion" => 6000218,
        "Vanguard Junrock" => 390070051,
        "Crown of Valor" => 20,
        "Empyrean Anthem" => 13,
        "Flash of Electric Reflection" => 37,
        "Flower of Tinged Yearning" => 38,
        "Heart of Evil's Purge" => 34,
        "Lingering Tunes" => 9,
        "Moonlit Clouds" => 8,
        "Pact of Neonlight Leap" => 24,
        "Rejuvenating Glow" => 7,
        "Thorns of Ambition" => 39,
        "Void Thunder" => 3,
        "Vow for Tomorrow" => 40,
        "Anna" => 1213,
        "Augusta" => 1306,
        "Baizhi" => 1103,
        "Mortefi" => 1204,
        "Qingxiao" => 1413,
        "Rover" => 1309,
        "Sanhua" => 1102,
        "Verina" => 1503,
        _ => panic!("unmapped label {name}"),
    }
}

pub(super) fn check(frame: &Frame, bag: &EchoBag, label: &Label, raw: &Value, path: &Path) {
    let result = ACTIVE.identify(frame, bag);
    let context = format!("{path:?} {:?} {result:?}", frame.size());
    println!("{context}");
    if raw.get("echo_name").is_some() {
        assert_eq!(
            result.echo.map(|m| m.id),
            label.echo_name.as_deref().map(id),
            "{context}"
        );
    }
    if raw.get("sonata").is_some() {
        assert_eq!(
            result.sonata.map(|m| m.id),
            label.sonata.as_deref().map(id),
            "{context}"
        );
    }
    if raw.get("locked").is_some() {
        assert_eq!(result.locked, label.locked, "{context}");
    }
    if raw.get("discarded").is_some() {
        assert_eq!(result.discarded, label.discarded, "{context}");
    }
    if raw.get("equipped_by").is_some() {
        assert_eq!(
            result.owner.map(|o| match o {
                Owner::Unequipped => None,
                Owner::Equipped(m) => Some(m.id),
            }),
            Some(label.equipped_by.as_deref().map(id)),
            "{context}"
        );
    }
    let owner = match result.owner {
        Some(Owner::Equipped(m)) => Some(m.id),
        _ => None,
    };
    if owner == Some(1309) {
        let mut pixels = frame.rgb8().into_owned();
        let (w, _) = frame.size();
        let tile = bag.selected_tile;
        let side = (tile.right - tile.left) / 2;
        for y in tile.top..tile.top + side {
            pixels[(y * w + tile.left) * 3..(y * w + tile.left + side) * 3].fill(0);
        }
        let hidden = super::screen::changed(frame, pixels).unwrap();
        let mut expected = result;
        expected.owner = None;
        assert_eq!(
            ACTIVE.identify(&hidden, bag),
            expected,
            "covered Rover badge {context}"
        );
    }
    for (kind, key) in [
        (Echo, result.echo.map(|m| m.id)),
        (Sonata, result.sonata.map(|m| m.id)),
        (Resonator, owner),
    ] {
        let Some(key) = key else { continue };
        let missing = load(Some((kind, key))).identify(frame, bag);
        let mut expected = result;
        match kind {
            Echo => expected.echo = None,
            Sonata => expected.sonata = None,
            Resonator => expected.owner = None,
            _ => unreachable!(),
        }
        assert_eq!(missing, expected, "missing {kind:?} {context}");
    }
}

#[test]
fn same_art_with_a_different_emblem() -> super::Result<()> {
    let dir =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/golden/3840x2160_16x9_sdr");
    let (Some(a), Some(b)) = (
        super::media(&dir.join("echo_1c_lv0.png"))?,
        super::media(&dir.join("echo_3c_lv5.png"))?,
    ) else {
        return Ok(());
    };
    let frame = super::decode(a)?;
    let source = super::decode(b)?;
    let bag = wuwakit_vision::screen::classify(&frame).bag.unwrap();
    let mut pixels = frame.rgb8().into_owned();
    let other = source.rgb8();
    let (w, _) = frame.size();
    let rect = bag.sonata;
    for y in rect.top..rect.bottom {
        let range = (y * w + rect.left) * 3..(y * w + rect.right) * 3;
        pixels[range.clone()].copy_from_slice(&other[range]);
    }
    let changed = super::screen::changed(&frame, pixels)?;
    let mut original = ACTIVE.identify(&frame, &bag);
    let swapped = ACTIVE.identify(&changed, &bag);
    assert_eq!(original.sonata.unwrap().id, 9);
    assert_eq!(swapped.sonata.unwrap().id, 39);
    original.sonata = swapped.sonata;
    assert_eq!(original, swapped);
    Ok(())
}
