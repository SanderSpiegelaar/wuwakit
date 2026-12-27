use super::*;
use serde_json::json;

fn echo() -> Item {
    let id = "a3555f48-95bf-4ec8-8efe-c43422639751";
    Item {
        upsert: Upsert::Echo {
            id: id.into(),
            record: serde_json::from_value(json!({
                "instanceId": id, "echoId": 42, "equippedBy": null, "substats": []
            }))
            .unwrap(),
        },
        screen_times: BTreeMap::from([(ScreenGroup::EchoBag, 123), (ScreenGroup::EchoTune, 456)]),
    }
}

async fn outbox(store: &Store) -> Result<Vec<Change>> {
    store
        .0
        .call_raw(|db| {
            let mut query = db.prepare("SELECT change_json FROM outbox ORDER BY seq")?;
            query
                .query_map([], |row| row.get::<_, String>(0))?
                .map(|json| Ok(serde_json::from_str(&json?)?))
                .collect()
        })
        .await?
}

#[tokio::test]
async fn record_and_queue_entry_commit_together() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let paths = Paths::acquire(dir.path())?;
    let store = Store::open(&paths).await?;
    store.set_paired(true).await?;
    store
        .0
        .call(|db| {
            db.execute_batch(
                "CREATE TEMP TRIGGER fail_queue BEFORE INSERT ON outbox
                 WHEN EXISTS (SELECT 1 FROM items)
                 BEGIN SELECT RAISE(ABORT, 'after item write'); END;",
            )
        })
        .await?;
    let error = store.save(vec![echo()]).await.unwrap_err();
    assert!(error.to_string().contains("after item write"), "{error}");
    store.0.close().await?;

    let store = Store::open(&paths).await?;
    assert!(store.items().await?.is_empty());
    assert!(outbox(&store).await?.is_empty());
    let item = echo();
    store.save(vec![item.clone()]).await?;
    assert_eq!(store.items().await?, std::slice::from_ref(&item));
    assert_eq!(outbox(&store).await?, [Change::Upsert(item.upsert)]);
    Ok(())
}

#[tokio::test]
async fn unknown_fields_stay_absent_after_reload() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let paths = Paths::acquire(dir.path())?;
    let store = Store::open(&paths).await?;
    store.set_paired(true).await?;
    let original = echo();
    let mut edited = original.clone();
    if let Upsert::Echo { record, .. } = &mut edited.upsert {
        record.locked = Some(false);
    }
    store.save(vec![original.clone()]).await?;
    store.save(vec![edited.clone()]).await?;
    store.0.close().await?;

    let store = Store::open(&paths).await?;
    assert_eq!(store.items().await?, std::slice::from_ref(&edited));
    assert_eq!(
        outbox(&store).await?,
        [
            Change::Upsert(original.upsert),
            Change::Upsert(edited.upsert)
        ]
    );
    Ok(())
}

#[tokio::test]
async fn newer_schema_is_refused() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let paths = Paths::acquire(dir.path())?;
    let path = paths.data.join("state.db");
    rusqlite::Connection::open(&path)?.execute_batch(
        "CREATE TABLE future (data TEXT); INSERT INTO future VALUES ('keep'); PRAGMA user_version = 3;",
    )?;
    let before = std::fs::read(&path)?;
    let result = Store::open(&paths).await;
    assert!(matches!(result, Err(e) if e.to_string().contains("schema version 3")));
    assert_eq!(std::fs::read(path)?, before);
    Ok(())
}

#[tokio::test]
async fn unpaired_write_queues_nothing() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let paths = Paths::acquire(dir.path())?;
    let store = Store::open(&paths).await?;
    store.save(vec![echo()]).await?;
    assert_eq!(store.items().await?, [echo()]);
    assert!(outbox(&store).await?.is_empty());
    Ok(())
}

#[tokio::test]
async fn invalid_record_rolls_back_whole_write() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let paths = Paths::acquire(dir.path())?;
    let store = Store::open(&paths).await?;
    store.set_paired(true).await?;
    let invalid = Item {
        upsert: Upsert::Resonator {
            id: "1".into(),
            record: serde_json::from_value(json!({"resonatorId": 1, "resonanceChain": 7}))?,
        },
        screen_times: BTreeMap::new(),
    };
    let error = store.save(vec![echo(), invalid]).await.unwrap_err();
    assert!(
        error.to_string().contains("InvalidResonanceChain"),
        "{error}"
    );
    assert!(store.items().await?.is_empty());
    assert!(outbox(&store).await?.is_empty());
    Ok(())
}

#[tokio::test]
async fn two_connections_open_and_save_together() -> Result<()> {
    for _ in 0..10 {
        let dir = tempfile::tempdir()?;
        let paths = Paths::acquire(dir.path())?;
        let (a, b) = tokio::join!(Store::open(&paths), Store::open(&paths));
        let (a, b) = (a?, b?);
        let (first, second) = tokio::join!(a.save(vec![echo()]), b.save(vec![echo()]));
        first?;
        second?;
    }
    Ok(())
}
