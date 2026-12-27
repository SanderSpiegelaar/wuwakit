use super::{Store, rusqlite};
use anyhow::{Result, ensure};
use rusqlite::{OptionalExtension, Transaction, TransactionBehavior};
use serde::Serialize;
use serde_json::value::RawValue;
use tokio::sync::watch;
use wuwakit_schema::{SYNC_BATCH_LIMIT, WOS_SCHEMA_VERSION};

pub(crate) const MAX_BYTES: usize = 4 * 1024 * 1024;

pub(crate) struct Batch {
    pub id: String,
    pub body: String,
    pub ids: Vec<String>,
}

impl Store {
    pub(crate) fn writes(&self) -> watch::Receiver<()> {
        self.1.subscribe()
    }

    pub(crate) async fn batch(&self, patch: String) -> Result<Option<Batch>> {
        self.0
            .call_raw(move |db| {
                let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
                let saved = tx
                    .query_row(
                        "SELECT batch_id, batch_body, batch_body ->> 'schemaVersion' IS ?1
                         FROM outbox ORDER BY seq LIMIT 1",
                        [WOS_SCHEMA_VERSION],
                        |r| {
                            Ok((
                                r.get::<_, Option<String>>(0)?,
                                r.get::<_, Option<String>>(1)?,
                                r.get::<_, bool>(2)?,
                            ))
                        },
                    )
                    .optional()?;
                let (id, body) = match saved {
                    None => return Ok(None),
                    Some((Some(id), Some(body), true)) => (id, body),
                    Some((Some(_), Some(_), false) | (None, None, _)) => {
                        // A change to the record schema must also migrate outbox.change_json.
                        if let Some((Some(id), _, _)) = saved {
                            tx.execute("UPDATE outbox SET batch_id=NULL, batch_body=NULL WHERE batch_id=?1",[id])?;
                        }
                        let Some(batch) = claim(&tx, &patch)? else {
                            tx.commit()?;
                            return Ok(None);
                        };
                        batch
                    }
                    _ => anyhow::bail!("Incomplete saved sync batch"),
                };
                let ids = tx
                    .prepare(
                        "SELECT change_json ->> 'id' FROM outbox WHERE batch_id = ?1 ORDER BY seq",
                    )?
                    .query_map([&id], |r| r.get(0))?
                    .collect::<rusqlite::Result<_>>()?;
                tx.commit()?;
                Ok(Some(Batch { id, body, ids }))
            })
            .await?
    }

    pub(crate) async fn acknowledge(&self, id: String) -> Result<()> {
        self.0
            .call(move |db| {
                let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
                tx.execute(
                    "DELETE FROM rejected_changes AS r WHERE EXISTS (
                    SELECT 1 FROM outbox AS o WHERE o.batch_id = ?1 AND o.seq > r.seq
                    AND o.change_json ->> 'kind' = r.change_json ->> 'kind'
                    AND o.change_json ->> 'id' = r.change_json ->> 'id')",
                    [&id],
                )?;
                tx.execute("DELETE FROM outbox WHERE batch_id = ?1", [id])?;
                tx.commit()
            })
            .await?;
        Ok(())
    }

    pub(crate) async fn reject(&self, id: String, index: usize, reason: String) -> Result<()> {
        self.0
            .call(move |db| {
                let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
                let write: Vec<u8> = tx.query_row(
                    "SELECT write_id FROM outbox WHERE batch_id = ?1
                     ORDER BY seq LIMIT 1 OFFSET ?2",
                    (&id, index as i64),
                    |r| r.get(0),
                )?;
                reject_write(&tx, &write, &reason)?;
                tx.execute(
                    "UPDATE outbox SET batch_id = NULL, batch_body = NULL WHERE batch_id = ?1",
                    [id],
                )?;
                tx.commit()
            })
            .await?;
        Ok(())
    }
}

pub(super) fn retry_after_update(tx: &Transaction) -> rusqlite::Result<()> {
    if tx.execute(
        "UPDATE settings SET app_version=?1 WHERE app_version IS NOT ?1",
        [env!("CARGO_PKG_VERSION")],
    )? == 0
    {
        return Ok(());
    }
    // Every queued record is the current local state, so members of one write may split.
    // A newer queued change replaces a member. Its partner must still go out.
    tx.execute_batch(
        "INSERT INTO outbox (write_id, change_json)
         SELECT r.write_id, r.change_json FROM rejected_changes r
         LEFT JOIN items i ON i.kind = r.change_json ->> 'kind' AND i.id = r.change_json ->> 'id'
         WHERE i.record IS (r.change_json -> 'record')
           AND NOT EXISTS (
               SELECT 1 FROM outbox o WHERE o.seq > r.seq
               AND o.change_json ->> 'kind' = r.change_json ->> 'kind'
               AND o.change_json ->> 'id' = r.change_json ->> 'id'
           )
         ORDER BY r.seq;
         DELETE FROM rejected_changes AS r WHERE EXISTS (
             SELECT 1 FROM outbox o
             WHERE o.write_id = r.write_id AND o.change_json = r.change_json
         );",
    )
}

fn reject_write(tx: &Transaction, write: &[u8], reason: &str) -> rusqlite::Result<()> {
    tx.execute(
        "INSERT INTO rejected_changes (seq, write_id, change_json, reason)
                SELECT seq, write_id, change_json, ?2 FROM outbox WHERE write_id = ?1",
        (write, reason),
    )?;
    tx.execute("DELETE FROM outbox WHERE write_id = ?1", [write])?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Envelope<'a> {
    schema_version: u32,
    patch: &'a str,
    batch_id: &'a str,
    changes: Vec<Box<RawValue>>,
}

fn claim(tx: &Transaction, patch: &str) -> Result<Option<(String, String)>> {
    let id: String = tx.query_row("SELECT hex(randomblob(16))", [], |r| r.get(0))?;
    let mut request = Envelope {
        schema_version: WOS_SCHEMA_VERSION,
        patch,
        batch_id: &id,
        changes: vec![],
    };
    let overhead = serde_json::to_string(&request)?.len();
    ensure!(overhead < MAX_BYTES, "Sync envelope exceeds body limit");
    // One lookahead row detects a write crossing the count limit.
    let mut groups = tx.prepare(
        "SELECT write_id, count(*), sum(octet_length(change_json)), max(seq)
         FROM (SELECT * FROM outbox ORDER BY seq LIMIT ?1)
         GROUP BY write_id ORDER BY min(seq)",
    )?;
    let mut count = 0;
    let mut bytes = overhead;
    let mut last = None;
    'scan: loop {
        let mut rows = groups.query([SYNC_BATCH_LIMIT as i64 + 1])?;
        while let Some(row) = rows.next()? {
            let n = row.get::<_, u32>(1)? as usize;
            let size = row.get::<_, i64>(2)? as usize;
            let next = bytes + size + n - usize::from(count == 0);
            if count + n > SYNC_BATCH_LIMIT || next > MAX_BYTES {
                if count == 0 {
                    reject_write(
                        tx,
                        &row.get::<_, Vec<u8>>(0)?,
                        "Local write exceeds sync limits",
                    )?;
                    continue 'scan;
                }
                break;
            }
            count += n;
            bytes = next;
            last = Some(row.get::<_, i64>(3)?);
        }
        break;
    }
    let Some(last) = last else { return Ok(None) };
    for row in tx
        .prepare("SELECT change_json FROM outbox WHERE seq <= ?1 ORDER BY seq")?
        .query_map([last], |r| r.get::<_, String>(0))?
    {
        request.changes.push(RawValue::from_string(row?)?);
    }
    let body = serde_json::to_string(&request)?;
    ensure!(body.len() <= MAX_BYTES, "Sync body exceeds limit");
    tx.execute(
        "UPDATE outbox SET batch_id = ?1 WHERE seq <= ?2",
        (&id, last),
    )?;
    tx.execute(
        "UPDATE outbox SET batch_body = ?1 WHERE seq = (SELECT min(seq) FROM outbox)",
        [&body],
    )?;
    Ok(Some((id, body)))
}
