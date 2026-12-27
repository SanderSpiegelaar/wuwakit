//! One SQLite worker per store. Clones send requests to the same worker.
use std::collections::BTreeMap;

use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use tokio_rusqlite::{Connection, rusqlite};
use wuwakit_schema::{
    Change, SYNC_BATCH_LIMIT, Upsert, validate_echo_json, validate_resonator_json,
    validate_weapon_json,
};

use crate::paths::Paths;

mod inventory;
pub(crate) mod outbox;

#[derive(Clone)]
pub struct Store(Connection, tokio::sync::watch::Sender<()>);

#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ScreenGroup {
    EchoBag,
    EchoUpgrade,
    EchoTune,
    EquipmentOwner,
    EchoSlot,
    ResonatorAttributes,
    ResonatorForte,
    ResonatorChain,
    ResonatorEchoes,
    WeaponInventory,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    pub upsert: Upsert,
    /// UTC milliseconds for each observed group after merging the reading.
    pub screen_times: BTreeMap<ScreenGroup, i64>,
}

impl Store {
    pub async fn open(paths: &Paths) -> Result<Self> {
        let db = Connection::open(paths.data.join("state.db")).await?;
        db.call_raw(migrate).await??;
        Ok(Self(db, paths.writes.clone()))
    }

    pub(crate) async fn versions(&self) -> Result<(Option<String>, Option<String>)> {
        Ok(self
            .0
            .call(|db| {
                db.query_row(
                    "SELECT active_version, previous_version FROM settings",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
            })
            .await?)
    }

    pub(crate) async fn activate(&self, active: String, previous: Option<String>) -> Result<()> {
        self.0
            .call(move |db| {
                db.execute(
                    "UPDATE settings SET active_version = ?1, previous_version = ?2",
                    (active, previous),
                )
            })
            .await?;
        Ok(())
    }

    pub async fn set_paired(&self, paired: bool) -> Result<()> {
        self.0
            .call(move |db| db.execute("UPDATE settings SET paired = ?1", [paired]))
            .await?;
        Ok(())
    }

    /// Save all merged records from one observation, including displaced items.
    pub async fn save(&self, items: Vec<Item>) -> Result<()> {
        self.save_inventory(items, None).await
    }

    pub(crate) async fn save_inventory(
        &self,
        items: Vec<Item>,
        resolved: Option<uuid::Uuid>,
    ) -> Result<()> {
        ensure!(
            items.len() <= SYNC_BATCH_LIMIT,
            "Local write exceeds sync batch limit"
        );
        let changed = self.1.clone();
        self.0
            .call_raw(move |db| {
                if save(db, items, resolved)? {
                    changed.send_replace(());
                }
                Ok(())
            })
            .await?
    }

    pub async fn items(&self) -> Result<Vec<Item>> {
        self.0
            .call_raw(|db| {
                let mut query = db.prepare(
                    "SELECT json_object('kind', kind, 'id', id, 'record', json(record)), screen_times
                     FROM items ORDER BY kind, id",
                )?;
                let mut rows = query.query([])?;
                let mut items = Vec::new();
                while let Some(row) = rows.next()? {
                    items.push(Item {
                        upsert: serde_json::from_str(&row.get::<_, String>(0)?)?,
                        screen_times: serde_json::from_str(&row.get::<_, String>(1)?)?,
                    });
                }
                Ok(items)
            })
            .await?
    }
}

fn migrate(db: &mut rusqlite::Connection) -> Result<()> {
    // Take the write lock before reading, so two first opens cannot both create the tables.
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let version: i64 = tx.pragma_query_value(None, "user_version", |row| row.get(0))?;
    match version {
        0 => tx.execute_batch(include_str!("v1.sql"))?,
        1 => {}
        2 => {}
        _ => anyhow::bail!("Unsupported state.db schema version {version}"),
    }
    if version < 2 {
        tx.execute_batch(
            "CREATE UNIQUE INDEX echo_slot ON items (
           json_extract(record, '$.equippedBy'), json_extract(record, '$.equippedSlot')
         ) WHERE kind = 'echo';
         CREATE UNIQUE INDEX weapon_owner ON items (
           json_extract(record, '$.equippedBy')
         ) WHERE kind = 'weapon';
         ALTER TABLE outbox ADD COLUMN batch_body TEXT;
         PRAGMA user_version = 2;",
        )?;
    }
    if !tx.column_exists(None, "settings", "app_version")? {
        tx.execute_batch("ALTER TABLE settings ADD COLUMN app_version TEXT")?;
    }
    outbox::retry_after_update(&tx)?;
    tx.commit()?;
    Ok(())
}

fn save(
    db: &mut rusqlite::Connection,
    items: Vec<Item>,
    resolved: Option<uuid::Uuid>,
) -> Result<bool> {
    let mut queued = false;
    // A read that later turns into a write fails at once when another connection writes.
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    if let Some(id) = resolved {
        ensure!(
            tx.execute(
                "DELETE FROM pending_matches WHERE id = ?1",
                [id.to_string()]
            )? == 1,
            "Match already resolved"
        );
    }
    let paired: bool = tx.query_row("SELECT paired FROM settings", [], |row| row.get(0))?;
    let write_id: Vec<u8> = tx.query_row("SELECT randomblob(16)", [], |row| row.get(0))?;
    for Item {
        upsert,
        screen_times,
    } in items
    {
        let (kind, id, record, validation) = match &upsert {
            Upsert::Echo { id, record } => {
                let json = serde_json::to_string(record)?;
                let result = validate_echo_json(&json).map(|item| item.instance_id.to_string());
                ("echo", id, json, result)
            }
            Upsert::Weapon { id, record } => {
                let json = serde_json::to_string(record)?;
                let result = validate_weapon_json(&json).map(|item| item.instance_id.to_string());
                ("weapon", id, json, result)
            }
            Upsert::Resonator { id, record } => {
                let json = serde_json::to_string(record)?;
                let result =
                    validate_resonator_json(&json).map(|item| item.resonator_id.to_string());
                ("resonator", id, json, result)
            }
        };
        let expected =
            validation.map_err(|errors| anyhow::anyhow!("Invalid {kind}: {errors:?}"))?;
        ensure!(*id == expected, "ID does not match {kind} record");
        let changed = tx.execute(
            "INSERT INTO items (kind, id, record, screen_times) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(kind, id) DO UPDATE SET record = excluded.record, screen_times = excluded.screen_times WHERE items.record != excluded.record",
            (kind, id, record, serde_json::to_string(&screen_times)?),
        )?;
        if changed == 0 {
            tx.execute(
                "UPDATE items SET screen_times = ?3 WHERE kind = ?1 AND id = ?2",
                (kind, id, serde_json::to_string(&screen_times)?),
            )?;
        } else if paired {
            queued = true;
            tx.execute(
                "INSERT INTO outbox (write_id, change_json) VALUES (?1, ?2)",
                (&write_id, serde_json::to_string(&Change::Upsert(upsert))?),
            )?;
        }
    }
    tx.commit()?;
    Ok(queued)
}

#[cfg(test)]
mod tests;
