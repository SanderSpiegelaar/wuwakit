use super::*;
use crate::inventory::Pending;
use uuid::Uuid;
use wuwakit_schema::RecordKind;

impl Store {
    pub(crate) async fn pending(&self) -> Result<BTreeMap<Uuid, Pending>> {
        self.0
            .call_raw(|db| {
                let mut query = db.prepare(
                    "SELECT id, observation, candidate_ids, screen_times FROM pending_matches",
                )?;
                let mut rows = query.query([])?;
                let mut pending = BTreeMap::new();
                while let Some(row) = rows.next()? {
                    pending.insert(
                        row.get::<_, String>(0)?.parse()?,
                        Pending {
                            observation: serde_json::from_str(&row.get::<_, String>(1)?)?,
                            candidates: serde_json::from_str(&row.get::<_, String>(2)?)?,
                            screen_times: serde_json::from_str(&row.get::<_, String>(3)?)?,
                        },
                    );
                }
                Ok(pending)
            })
            .await?
    }

    pub(crate) async fn save_pending(&self, id: Uuid, pending: &Pending) -> Result<()> {
        let values = (
            id.to_string(),
            serde_json::to_string(&pending.observation)?,
            serde_json::to_string(&pending.candidates)?,
            serde_json::to_string(&pending.screen_times)?,
        );
        self.0
            .call(move |db| {
                db.execute(
                    "INSERT INTO pending_matches (id, observation, candidate_ids, screen_times)
             VALUES (?1, ?2, ?3, ?4) ON CONFLICT(id) DO UPDATE SET
             observation = excluded.observation, candidate_ids = excluded.candidate_ids,
             screen_times = excluded.screen_times",
                    values,
                )
            })
            .await?;
        Ok(())
    }

    pub(crate) async fn remove_item(&self, kind: RecordKind, id: Uuid) -> Result<()> {
        let changed = self.1.clone();
        self.0
            .call_raw(move |db| {
                let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
                let id = id.to_string();
                let removed = tx.execute(
                    "DELETE FROM items WHERE kind = json_extract(?1, '$') AND id = ?2",
                    (serde_json::to_string(&kind)?, &id),
                )?;
                ensure!(removed == 1, "Item no longer exists");
                let queued = tx.execute(
                    "INSERT INTO outbox (write_id, change_json)
                        SELECT randomblob(16), ?1 FROM settings WHERE paired",
                    [serde_json::to_string(&Change::Remove { kind, id })?],
                )?;
                tx.commit()?;
                if queued != 0 {
                    changed.send_replace(());
                }
                Ok(())
            })
            .await?
    }
}
