use super::*;
use crate::{paths::Paths, store::ScreenGroup::*};
use tempfile::TempDir;
use tokio_rusqlite::rusqlite::Connection;
use wuwakit_schema::{Change, StatKey, StatRoll, parse_bundle};

struct Fixture {
    _dir: TempDir,
    paths: Paths,
    patch: GameDataBundle,
    db: Connection,
}

impl Fixture {
    async fn new() -> Result<Self> {
        let dir = tempfile::tempdir()?;
        let paths = Paths::acquire(dir.path())?;
        let mut patch =
            parse_bundle(include_str!("../../../../tests/golden/bundle/valid.json")).unwrap();
        for level in [5, 25] {
            let mut row = patch.echo_tables.main_stats[0].clone();
            row.level = level;
            patch.echo_tables.main_stats.push(row);
        }
        patch.entities.resonators[1].weapon_type = patch.entities.resonators[0].weapon_type;
        let db = Connection::open(paths.data.join("state.db"))?;
        Store::open(&paths).await?.set_paired(true).await?;
        Ok(Self {
            _dir: dir,
            paths,
            patch,
            db,
        })
    }

    async fn open(&self) -> Result<Inventory<'_>> {
        Inventory::load(Store::open(&self.paths).await?, &self.patch).await
    }

    fn writes(&self) -> Result<Vec<(Vec<u8>, Change)>> {
        let mut query = self
            .db
            .prepare("SELECT write_id, change_json FROM outbox ORDER BY seq")?;
        query
            .query_map([], |row| Ok((row.get(0)?, row.get::<_, String>(1)?)))?
            .map(|pair| {
                let (id, json) = pair?;
                Ok((id, serde_json::from_str(&json)?))
            })
            .collect()
    }
}

fn roll(value: f64) -> StatRoll {
    StatRoll {
        key: StatKey::CritRate,
        value,
    }
}

fn reading(owner: u32, level: u8) -> EchoObservation {
    EchoObservation {
        echo_id: Some(3),
        sonata_id: Some(5),
        cost: Some(1),
        rarity: Some(5),
        level: Some(level),
        main_stat: Some(StatRoll {
            key: StatKey::AtkPct,
            value: 1.5,
        }),
        substats: Some(vec![]),
        equipped_by: Some(Some(owner)),
        equipped_slot: Some(1),
        locked: Some(true),
        discarded: Some(false),
    }
}

fn tune() -> Observation {
    Observation::Echo(EchoObservation {
        substats: Some(vec![roll(8.6)]),
        ..Default::default()
    })
}

impl Inventory<'_> {
    async fn scan(&mut self, time: i64, read: EchoObservation) -> Result<Uuid> {
        let Outcome::Saved(id) = self
            .observe(ResonatorEchoes, time, Observation::Echo(read))
            .await?
        else {
            anyhow::bail!("Expected a saved Echo")
        };
        Ok(id)
    }

    fn item(&self, id: Uuid) -> &EchoItem {
        self.echoes().iter().find(|e| e.instance_id == id).unwrap()
    }
}

#[tokio::test]
async fn swap_shares_one_write_id() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let a = inv.scan(1, reading(1, 0)).await?;
    let b = inv.scan(2, reading(1204, 5)).await?;
    assert_eq!(inv.scan(3, reading(1204, 0)).await?, a);
    let writes = f.writes()?;
    assert_eq!(writes.len(), 4);
    assert_eq!(writes[2].0, writes[3].0);
    assert_ne!(writes[1].0, writes[2].0);
    let mut inv = f.open().await?;
    assert_eq!(
        (inv.item(b).equipped_by, inv.item(b).equipped_slot),
        (None, None)
    );
    assert_eq!(inv.item(a).equipped_by, Some(Some(1204)));
    assert_eq!(inv.scan(4, reading(1, 5)).await?, b);
    assert_eq!(inv.scan(5, reading(1, 5)).await?, b);
    assert_eq!(f.writes()?.len(), 5);
    assert_eq!(inv.echoes().len(), 2);
    Ok(())
}

#[tokio::test]
async fn two_equal_copies_tune_only_the_selected_one() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let a = inv.scan(1, reading(1, 5)).await?;
    let b = inv.add_copy(a).await?;
    let copy = inv.item(b);
    assert_eq!(
        (
            copy.equipped_by,
            copy.equipped_slot,
            copy.locked,
            copy.discarded
        ),
        (None, None, None, None)
    );
    assert_eq!(inv.scan(2, reading(1204, 5)).await?, b);
    assert_eq!(inv.observe(EchoTune, 3, tune()).await?, Outcome::Saved(b));
    let inv = f.open().await?;
    assert_eq!(inv.item(b).substats, Some(vec![roll(8.6)]));
    assert_eq!(inv.item(a).substats, Some(vec![]));
    assert_eq!(inv.item(a).equipped_by, Some(Some(1)));
    Ok(())
}

#[tokio::test]
async fn interrupted_session_makes_later_change_unclear() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let id = inv.scan(1, reading(1, 0)).await?;
    inv.end_session();
    assert_eq!(
        inv.observe(
            EchoUpgrade,
            2,
            Observation::Echo(EchoObservation {
                level: Some(5),
                ..Default::default()
            })
        )
        .await?,
        Outcome::Ignored
    );
    let Outcome::Pending(p) = inv
        .observe(ResonatorEchoes, 3, Observation::Echo(reading(1, 5)))
        .await?
    else {
        panic!()
    };
    assert_eq!(inv.pending()[&p].candidates, [id]);
    let sender = inv.store.writes();
    inv.remove(id).await?;
    assert!(sender.has_changed()?);
    assert!(inv.answer(p, Some(id)).await.is_err());
    assert_eq!(inv.answer(p, None).await?, p);
    assert_eq!(f.open().await?.item(p).level, Some(5));
    assert!(
        matches!(&f.writes()?[1].1,Change::Remove{kind:RecordKind::Echo,id:removed} if *removed == id.to_string())
    );
    Ok(())
}

#[tokio::test]
async fn pending_item_is_not_queued() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let a = inv.scan(1, reading(1, 0)).await?;
    inv.end_session();
    let read = Observation::Echo(reading(1, 5));
    let Outcome::Pending(p) = inv.observe(ResonatorEchoes, 2, read.clone()).await? else {
        panic!()
    };
    let mut inv = f.open().await?;
    assert_eq!(
        inv.observe(ResonatorEchoes, 3, read).await?,
        Outcome::Pending(p)
    );
    assert_eq!(inv.observe(EchoTune, 4, tune()).await?, Outcome::Pending(p));
    let mut inv = f.open().await?;
    assert_eq!(inv.pending().len(), 1);
    assert_eq!(inv.item(a).level, Some(0));
    assert_eq!(f.writes()?.len(), 1);
    assert_eq!(inv.answer(p, Some(a)).await?, a);
    assert_eq!(inv.item(a).substats, Some(vec![roll(8.6)]));
    assert!(f.open().await?.pending().is_empty());
    assert_eq!(f.writes()?.len(), 2);
    Ok(())
}

#[tokio::test]
async fn older_group_reading_is_ignored() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let id = inv.scan(10, reading(1, 5)).await?;
    inv.scan(20, reading(1, 5)).await?;
    let mut inv = f.open().await?;
    let stale = Observation::Echo(reading(1204, 5));
    assert_eq!(
        inv.observe(ResonatorEchoes, 15, stale).await?,
        Outcome::Ignored
    );
    inv.scan(21, reading(1, 5)).await?;
    assert_eq!(inv.observe(EchoTune, 15, tune()).await?, Outcome::Saved(id));
    assert_eq!(inv.item(id).equipped_by, Some(Some(1)));
    assert_eq!(f.writes()?.len(), 2);
    Ok(())
}

#[tokio::test]
async fn failed_save_preserves_memory_disk_and_queue() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    inv.scan(1, reading(1, 0)).await?;
    inv.scan(2, reading(1204, 5)).await?;
    let before = inv.echoes().to_vec();
    f.db.execute_batch(
        "CREATE TRIGGER reject_swap BEFORE INSERT ON outbox
        WHEN (SELECT count(*) FROM outbox) = 3 BEGIN SELECT RAISE(ABORT, 'queue full'); END;",
    )?;
    assert!(
        inv.scan(3, reading(1204, 0))
            .await
            .unwrap_err()
            .to_string()
            .contains("queue full")
    );
    assert_eq!(inv.echoes(), before);
    let reopened = f.open().await?;
    for item in before {
        assert_eq!(reopened.item(item.instance_id), &item);
    }
    assert_eq!(f.writes()?.len(), 2);
    Ok(())
}

#[tokio::test]
async fn identical_weapons_keep_distinct_owners() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let read = |owner| {
        Observation::Weapon(WeaponObservation {
            weapon_id: Some(2),
            level: Some(1),
            ascension: Some(0),
            rank: Some(1),
            equipped_by: Some(Some(owner)),
        })
    };
    let Outcome::Saved(a) = inv.observe(WeaponInventory, 1, read(1)).await? else {
        panic!()
    };
    let b = inv.add_copy(a).await?;
    assert_eq!(
        inv.observe(WeaponInventory, 2, read(1204)).await?,
        Outcome::Saved(b)
    );
    assert_eq!(
        inv.observe(WeaponInventory, 3, read(1)).await?,
        Outcome::Saved(a)
    );
    let inv = f.open().await?;
    assert_eq!(inv.weapons().len(), 2);
    assert!(
        inv.weapons()
            .iter()
            .any(|w| w.instance_id == b && w.equipped_by == Some(Some(1204)))
    );
    Ok(())
}

#[tokio::test]
async fn transducer_change_waits_for_the_player() -> Result<()> {
    let mut f = Fixture::new().await?;
    let mut read = reading(1, 25);
    let mut rolls = vec![roll(7.0)];
    for key in [
        StatKey::HpFlat,
        StatKey::AtkFlat,
        StatKey::DefFlat,
        StatKey::CritDmg,
    ] {
        let mut tier = f.patch.echo_tables.substats[0].clone();
        tier.key = key;
        f.patch.echo_tables.substats.push(tier);
        rolls.push(StatRoll { key, value: 7.0 });
    }
    read.substats = Some(rolls.clone());
    let mut inv = f.open().await?;
    let a = inv.scan(1, read.clone()).await?;
    let b = inv.add_copy(a).await?;
    read.equipped_by = Some(Some(1204));
    assert_eq!(inv.scan(2, read.clone()).await?, b);
    inv.end_session();
    rolls[0] = roll(8.6);
    read.substats = Some(rolls);
    let Outcome::Pending(p) = inv
        .observe(ResonatorEchoes, 3, Observation::Echo(read))
        .await?
    else {
        panic!()
    };
    assert_eq!(inv.pending()[&p].candidates.len(), 2);
    inv.answer(p, Some(b)).await?;
    assert_eq!(inv.item(a).equipped_by, Some(Some(1)));
    assert_eq!(inv.item(a).substats.as_ref().unwrap()[0], roll(7.0));
    Ok(())
}

#[tokio::test]
async fn answer_applies_owner_displacement_in_one_write() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let a = inv.scan(1, reading(1, 0)).await?;
    let b = inv.scan(2, reading(1204, 25)).await?;
    inv.end_session();
    let Outcome::Pending(p) = inv
        .observe(ResonatorEchoes, 3, Observation::Echo(reading(1204, 5)))
        .await?
    else {
        panic!()
    };
    assert_eq!(inv.answer(p, Some(a)).await?, a);
    let inv = f.open().await?;
    assert!(inv.pending().is_empty());
    assert_eq!(inv.item(a).equipped_by, Some(Some(1204)));
    assert_eq!(
        (inv.item(b).equipped_by, inv.item(b).equipped_slot),
        (None, None)
    );
    let writes = f.writes()?;
    assert_eq!(writes.len(), 4);
    assert_eq!(writes[2].0, writes[3].0);
    Ok(())
}

#[tokio::test]
async fn missing_selection_cannot_tune_the_previous_echo() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let id = inv.scan(1, reading(1, 5)).await?;
    let mut incomplete = reading(1204, 5);
    incomplete.sonata_id = None;
    assert_eq!(
        inv.observe(EchoBag, 2, Observation::Echo(incomplete))
            .await?,
        Outcome::Ignored
    );
    assert_eq!(inv.observe(EchoTune, 3, tune()).await?, Outcome::Ignored);
    assert_eq!(inv.item(id).substats, Some(vec![]));
    Ok(())
}

async fn pending_echo(inv: &mut Inventory<'_>) -> Result<(Uuid, Uuid)> {
    let a = inv.scan(1, reading(1, 0)).await?;
    inv.end_session();
    let Outcome::Pending(p) = inv
        .observe(ResonatorEchoes, 2, Observation::Echo(reading(1204, 5)))
        .await?
    else {
        panic!()
    };
    Ok((a, p))
}

async fn upgraded(inv: &mut Inventory<'_>) -> Result<(Uuid, Uuid)> {
    let (a, p) = pending_echo(inv).await?;
    inv.observe(EchoBag, 3, Observation::Echo(reading(1, 0)))
        .await?;
    assert_eq!(
        inv.observe(EchoUpgrade, 4, Observation::Echo(reading(1, 5)))
            .await?,
        Outcome::Saved(a)
    );
    Ok((a, p))
}

#[tokio::test]
async fn known_echo_keeps_tune_selection() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let (a, p) = upgraded(&mut inv).await?;
    assert_eq!(inv.scan(5, reading(1, 5)).await?, a);
    assert_eq!(inv.observe(EchoTune, 6, tune()).await?, Outcome::Saved(a));
    assert_eq!(
        inv.pending()[&p].observation.read(),
        Observation::Echo(reading(1204, 5))
    );
    Ok(())
}

#[tokio::test]
async fn known_pending_accepts_both_answers() -> Result<()> {
    for same in [false, true] {
        let f = Fixture::new().await?;
        let mut inv = f.open().await?;
        let (a, p) = upgraded(&mut inv).await?;
        let id = inv.answer(p, same.then_some(a)).await?;
        assert_eq!(id, if same { a } else { p });
        // A was seen on 1 after the pending reading, so the answer does not move it.
        let owner = if same { 1 } else { 1204 };
        assert_eq!(inv.item(id).equipped_by, Some(Some(owner)));
        assert!(f.open().await?.pending().is_empty());
    }
    Ok(())
}

#[tokio::test]
async fn partial_pending_requires_unique_agreement() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let (_, p) = pending_echo(&mut inv).await?;
    let mut read = reading(1204, 5);
    read.cost = None;
    assert_eq!(
        inv.observe(ResonatorEchoes, 3, Observation::Echo(read.clone()))
            .await?,
        Outcome::Pending(p)
    );
    read.locked = Some(false);
    let Outcome::Pending(q) = inv
        .observe(ResonatorEchoes, 4, Observation::Echo(read.clone()))
        .await?
    else {
        panic!()
    };
    assert_ne!(p, q);
    read.locked = None;
    for time in 5..8 {
        inv.observe(ResonatorEchoes, time, Observation::Echo(read.clone()))
            .await?;
        assert_eq!(inv.pending().len(), 3);
    }
    Ok(())
}

#[tokio::test]
async fn ignored_read_clears_selection() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    inv.scan(10, reading(1, 5)).await?;
    inv.scan(11, reading(1204, 0)).await?;
    assert_eq!(
        inv.observe(ResonatorEchoes, 9, Observation::Echo(reading(1, 5)))
            .await?,
        Outcome::Ignored
    );
    assert_eq!(
        inv.observe(EchoUpgrade, 12, Observation::Echo(reading(1204, 5)))
            .await?,
        Outcome::Ignored
    );
    Ok(())
}

#[tokio::test]
async fn older_echo_cannot_take_newer_slot() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let holder = inv.scan(4, reading(1, 5)).await?;
    let other = inv.scan(3, reading(1, 0)).await?;
    let inv = f.open().await?;
    assert_eq!(inv.item(holder).equipped_by, Some(Some(1)));
    assert_eq!(
        (inv.item(other).equipped_by, inv.item(other).equipped_slot),
        (None, None)
    );
    Ok(())
}

#[tokio::test]
async fn newer_weapon_holder_survives_answers() -> Result<()> {
    for choice in [None, Some(0), Some(1)] {
        let f = Fixture::new().await?;
        let mut inv = f.open().await?;
        let read = |rank, owner| {
            Observation::Weapon(WeaponObservation {
                weapon_id: Some(2),
                level: Some(1),
                ascension: Some(0),
                rank: Some(rank),
                equipped_by: Some(Some(owner)),
            })
        };
        let Outcome::Saved(a) = inv.observe(WeaponInventory, 1, read(1, 1)).await? else {
            panic!()
        };
        inv.add_copy(a).await?;
        inv.end_session();
        let Outcome::Pending(p) = inv.observe(WeaponInventory, 3, read(2, 1204)).await? else {
            panic!()
        };
        let same = choice.map(|i| inv.pending()[&p].candidates[i]);
        inv.session
            .seen
            .extend(inv.pending()[&p].candidates.clone());
        let Outcome::Saved(holder) = inv.observe(WeaponInventory, 4, read(3, 1204)).await? else {
            panic!()
        };
        let mut inv = f.open().await?;
        let id = inv.answer(p, same).await?;
        let inv = f.open().await?;
        assert!(
            inv.weapons()
                .iter()
                .any(|w| w.instance_id == id && w.equipped_by.is_none())
        );
        assert!(
            inv.weapons()
                .iter()
                .any(|w| w.instance_id == holder && w.equipped_by == Some(Some(1204)))
        );
    }
    Ok(())
}

#[tokio::test]
async fn dismiss_forgets_pending_without_sync() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let (_, p) = pending_echo(&mut inv).await?;
    inv.dismiss(p).await?;
    assert!(inv.pending().is_empty());
    assert_eq!(inv.observe(EchoTune, 3, tune()).await?, Outcome::Ignored);
    assert!(f.open().await?.pending().is_empty());
    assert_eq!(f.writes()?.len(), 1);
    Ok(())
}

#[tokio::test]
async fn late_reading_does_not_restore_a_lost_slot() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let a = inv.scan(1, reading(1, 5)).await?;
    let b = inv.scan(4, reading(1, 0)).await?;
    let mut bag = reading(1, 0);
    bag.equipped_by = Some(None);
    bag.equipped_slot = None;
    assert_eq!(inv.scan(5, bag).await?, b);
    inv.observe(EchoBag, 3, Observation::Echo(reading(1, 5)))
        .await?;
    let inv = f.open().await?;
    let a = inv.item(a);
    assert_eq!((a.equipped_by, a.equipped_slot), (None, None));
    assert_eq!(inv.item(b).equipped_by, Some(None));
    Ok(())
}

#[tokio::test]
async fn contradictory_tune_clears_pending_selection() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let (_, p) = pending_echo(&mut inv).await?;
    let mut other = reading(1204, 5);
    other.echo_id = Some(4);
    assert_eq!(
        inv.observe(EchoTune, 3, Observation::Echo(other)).await?,
        Outcome::Ignored
    );
    assert_eq!(inv.observe(EchoTune, 4, tune()).await?, Outcome::Ignored);
    assert_eq!(
        inv.pending()[&p].observation.read(),
        Observation::Echo(reading(1204, 5))
    );
    Ok(())
}

#[tokio::test]
async fn bag_confirms_owner_without_refreshing_slot() -> Result<()> {
    for holder_time in [1, 3] {
        let f = Fixture::new().await?;
        let mut inv = f.open().await?;
        inv.scan(1, reading(1, 0)).await?;
        let holder = inv.scan(holder_time, reading(1204, 25)).await?;
        inv.end_session();
        let Outcome::Pending(p) = inv
            .observe(ResonatorEchoes, 2, Observation::Echo(reading(1204, 5)))
            .await?
        else {
            panic!()
        };
        let bag = |level| {
            Observation::Echo(EchoObservation {
                equipped_slot: None,
                ..reading(1204, level)
            })
        };
        if holder_time == 1 {
            assert_eq!(
                inv.observe(EchoBag, 3, bag(25)).await?,
                Outcome::Saved(holder)
            );
        }
        assert_eq!(inv.observe(EchoBag, 4, bag(5)).await?, Outcome::Pending(p));
        let new = f.open().await?.answer(p, None).await?;
        let inv = f.open().await?;
        assert_eq!(
            inv.item(holder).equipped_slot,
            (holder_time == 3).then_some(1)
        );
        assert_eq!(inv.item(new).equipped_slot, (holder_time == 1).then_some(1));
        assert_eq!(inv.item(holder).equipped_by, Some(Some(1204)));
        assert_eq!(inv.item(new).equipped_by, Some(Some(1204)));
    }
    Ok(())
}

#[tokio::test]
async fn bag_confirmed_owner_survives_either_answer_order() -> Result<()> {
    for reverse in [false, true] {
        let f = Fixture::new().await?;
        let mut inv = f.open().await?;
        let (_, a) = pending_echo(&mut inv).await?;
        let Outcome::Pending(b) = inv
            .observe(ResonatorEchoes, 3, Observation::Echo(reading(1204, 25)))
            .await?
        else {
            panic!()
        };
        let mut bag = reading(1204, 5);
        bag.equipped_slot = None;
        assert_eq!(
            inv.observe(EchoBag, 4, Observation::Echo(bag)).await?,
            Outcome::Pending(a)
        );
        for id in if reverse { [b, a] } else { [a, b] } {
            f.open().await?.answer(id, None).await?;
        }
        let mut inv = f.open().await?;
        assert_eq!(inv.item(a).equipped_by, Some(Some(1204)));
        assert_eq!(inv.item(a).equipped_slot, None);
        assert_eq!(inv.item(b).equipped_slot, Some(1));
        assert_eq!(inv.scan(5, reading(1, 25)).await?, b);
        assert_eq!(inv.scan(2, reading(1204, 5)).await?, a);
        assert_eq!(inv.item(a).equipped_slot, None);
    }
    Ok(())
}

#[tokio::test]
async fn unknown_owner_does_not_refresh_weapon_placement() -> Result<()> {
    for pending_first in [true, false] {
        let f = Fixture::new().await?;
        let mut inv = f.open().await?;
        let read = |rank, owner: Option<u32>| {
            Observation::Weapon(WeaponObservation {
                weapon_id: Some(2),
                level: Some(1),
                ascension: Some(0),
                rank: Some(rank),
                equipped_by: owner.map(Some),
            })
        };
        let Outcome::Saved(base) = inv.observe(WeaponInventory, 1, read(1, Some(1))).await? else {
            panic!()
        };
        inv.end_session();
        let Outcome::Pending(p) = inv.observe(WeaponInventory, 2, read(2, Some(1204))).await?
        else {
            panic!()
        };
        assert_eq!(
            inv.observe(WeaponInventory, 3, read(1, Some(1))).await?,
            Outcome::Saved(base)
        );
        let time = if pending_first { 4 } else { 1 };
        let Outcome::Saved(holder) = inv
            .observe(WeaponInventory, time, read(3, Some(1204)))
            .await?
        else {
            panic!()
        };
        inv.end_session();
        let (rank, expected, winner) = if pending_first {
            (2, Outcome::Pending(p), holder)
        } else {
            (3, Outcome::Saved(holder), p)
        };
        assert_eq!(
            inv.observe(WeaponInventory, 5, read(rank, None)).await?,
            expected
        );
        f.open().await?.answer(p, None).await?;
        let inv = f.open().await?;
        for w in inv.weapons().iter().filter(|w| w.instance_id != base) {
            assert_eq!(
                w.equipped_by,
                (w.instance_id == winner).then_some(Some(1204))
            );
        }
    }
    Ok(())
}

#[tokio::test]
async fn unknown_owner_does_not_confirm_displaced_echo() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let a = inv.scan(1, reading(1204, 5)).await?;
    let bag = EchoObservation {
        equipped_by: None,
        equipped_slot: None,
        ..reading(1204, 5)
    };
    assert_eq!(
        inv.observe(EchoBag, 3, Observation::Echo(bag)).await?,
        Outcome::Saved(a)
    );
    let b = f.open().await?.scan(2, reading(1204, 0)).await?;
    let inv = f.open().await?;
    assert_eq!(inv.item(a).equipped_by, None);
    assert_eq!(inv.item(a).equipped_slot, None);
    assert_eq!(inv.item(b).equipped_slot, Some(1));
    Ok(())
}

#[tokio::test]
async fn owner_change_after_the_slot_reading_drops_the_slot() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let bag = |owner| EchoObservation {
        equipped_by: owner,
        equipped_slot: None,
        ..reading(1, 5)
    };
    let Outcome::Saved(id) = inv
        .observe(EchoBag, 1, Observation::Echo(bag(None)))
        .await?
    else {
        panic!()
    };
    inv.end_session();
    let partial = |slot| {
        Observation::Echo(EchoObservation {
            cost: None,
            equipped_slot: slot,
            ..reading(1204, 5)
        })
    };
    let Outcome::Pending(p) = inv.observe(ResonatorEchoes, 2, partial(Some(1))).await? else {
        panic!()
    };
    let other = bag(Some(Some(1)));
    assert_eq!(
        inv.observe(EchoBag, 3, Observation::Echo(other)).await?,
        Outcome::Saved(id)
    );
    assert_eq!(
        inv.observe(EchoBag, 4, partial(None)).await?,
        Outcome::Pending(p)
    );
    f.open().await?.answer(p, Some(id)).await?;
    let inv = f.open().await?;
    assert_eq!(inv.item(id).equipped_by, Some(Some(1204)));
    assert_eq!(inv.item(id).equipped_slot, None);
    Ok(())
}

#[tokio::test]
async fn legacy_weapon_match_resolves_without_panicking() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let read = |rank, owner| {
        Observation::Weapon(WeaponObservation {
            weapon_id: Some(2),
            level: Some(1),
            ascension: Some(0),
            rank: Some(rank),
            equipped_by: Some(Some(owner)),
        })
    };
    let Outcome::Saved(holder) = inv.observe(WeaponInventory, 3, read(1, 1204)).await? else {
        panic!()
    };
    inv.end_session();
    let Outcome::Pending(p) = inv.observe(WeaponInventory, 2, read(2, 1204)).await? else {
        panic!()
    };
    f.db.execute(
        r#"UPDATE items SET screen_times = '{"weaponInventory":3}' WHERE id = ?1"#,
        [holder.to_string()],
    )?;
    f.db.execute(
        r#"UPDATE pending_matches SET screen_times = '{"weaponInventory":2}' WHERE id = ?1"#,
        [p.to_string()],
    )?;
    let mut inv = f.open().await?;
    assert_eq!(inv.answer(p, None).await?, p);
    let inv = f.open().await?;
    let holder = inv
        .weapons()
        .iter()
        .find(|w| w.instance_id == holder)
        .unwrap();
    let resolved = inv.weapons().iter().find(|w| w.instance_id == p).unwrap();
    assert_eq!(holder.equipped_by, Some(Some(1204)));
    assert_eq!(resolved.equipped_by, None);
    Ok(())
}

#[tokio::test]
async fn legacy_echo_match_resolves_without_panicking() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    inv.scan(1, reading(1, 0)).await?;
    let holder = inv.scan(3, reading(1204, 25)).await?;
    inv.end_session();
    let Outcome::Pending(p) = inv
        .observe(ResonatorEchoes, 2, Observation::Echo(reading(1204, 5)))
        .await?
    else {
        panic!()
    };
    f.db.execute(
        r#"UPDATE items SET screen_times = '{"resonatorEchoes":3}' WHERE id = ?1"#,
        [holder.to_string()],
    )?;
    f.db.execute(
        r#"UPDATE pending_matches SET screen_times = '{"resonatorEchoes":2,"echoBag":4}'"#,
        [],
    )?;
    let mut inv = f.open().await?;
    assert_eq!(inv.answer(p, None).await?, p);
    let inv = f.open().await?;
    assert_eq!(inv.item(holder).equipped_slot, Some(1));
    assert_eq!(inv.item(p).equipped_slot, None);
    assert_eq!(inv.item(p).equipped_by, Some(Some(1204)));
    Ok(())
}

#[tokio::test]
async fn legacy_echo_owner_change_resolves_without_panicking() -> Result<()> {
    let f = Fixture::new().await?;
    let mut inv = f.open().await?;
    let a = inv.scan(1, reading(1, 0)).await?;
    inv.end_session();
    let read = EchoObservation {
        equipped_by: Some(Some(1204)),
        equipped_slot: None,
        ..reading(1204, 5)
    };
    let Outcome::Pending(p) = inv
        .observe(ResonatorEchoes, 2, Observation::Echo(read))
        .await?
    else {
        panic!()
    };
    f.db.execute(
        r#"UPDATE items SET screen_times = '{"resonatorEchoes":1}' WHERE id = ?1"#,
        [a.to_string()],
    )?;
    f.db.execute(
        r#"UPDATE pending_matches SET screen_times = '{"resonatorEchoes":2}' WHERE id = ?1"#,
        [p.to_string()],
    )?;
    let mut inv = f.open().await?;
    assert_eq!(inv.answer(p, Some(a)).await?, a);
    let inv = f.open().await?;
    assert_eq!(inv.item(a).equipped_by, Some(Some(1204)));
    assert_eq!(inv.item(a).equipped_slot, None);
    Ok(())
}
