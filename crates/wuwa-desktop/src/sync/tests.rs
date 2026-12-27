use super::*;
use crate::{
    paths::Paths,
    store::{Item, outbox::MAX_BYTES},
};
use serde_json::{Value, json};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
    time::advance,
};
use tokio_rusqlite::rusqlite::Connection;
use wuwakit_schema::Upsert;

impl TokenSource for watch::Sender<Option<Secret>> {
    fn tokens(&self) -> watch::Receiver<Option<Secret>> {
        self.subscribe()
    }
}

fn item(id: u32, level: u32) -> Item {
    Item {
        upsert: Upsert::Resonator {
            id: id.to_string(),
            record: serde_json::from_value(json!({"resonatorId":id,"level":level})).unwrap(),
        },
        screen_times: Default::default(),
    }
}

struct Server {
    listener: TcpListener,
    tokens: watch::Sender<Option<Secret>>,
    store: Store,
    paths: Paths,
    _dir: tempfile::TempDir,
}

impl Server {
    async fn new() -> Result<Self> {
        let dir = tempfile::tempdir()?;
        let paths = Paths::acquire(dir.path())?;
        let store = Store::open(&paths).await?;
        store.set_paired(true).await?;
        Ok(Self {
            listener: TcpListener::bind("127.0.0.1:0").await?,
            tokens: watch::Sender::new(Some(Secret::new("test-device".into()))),
            store,
            paths,
            _dir: dir,
        })
    }

    fn sender(&self, patch: &str) -> Result<Sender> {
        let base = Url::parse(&format!("http://{}", self.listener.local_addr()?))?;
        Sender::new(self.store.clone(), &base, patch.into(), &self.tokens)
    }

    fn rejected(&self) -> Result<i64> {
        Ok(
            Connection::open(self.paths.data.join("state.db"))?.query_row(
                "SELECT count(*) FROM rejected_changes",
                [],
                |r| r.get(0),
            )?,
        )
    }

    async fn reply(&self, code: u16, body: &str) -> Result<String> {
        let (socket, _) = self.listener.accept().await?;
        let mut reader = BufReader::new(socket);
        let mut line = String::new();
        reader.read_line(&mut line).await?;
        ensure!(line.starts_with("POST /api/sync/diff "));
        let mut size = 0;
        let mut authorized = false;
        loop {
            line.clear();
            ensure!(reader.read_line(&mut line).await? > 0);
            if line == "\r\n" {
                break;
            }
            let (name, value) = line.split_once(':').unwrap();
            if name.eq_ignore_ascii_case("content-length") {
                size = value.trim().parse()?
            }
            if name.eq_ignore_ascii_case("authorization") {
                authorized = value.trim().strip_prefix("Bearer ")
                    == self.tokens.borrow().as_ref().map(Secret::expose);
            }
        }
        ensure!(authorized, "Missing or incorrect bearer header");
        ensure!(size <= MAX_BYTES);
        let mut bytes = vec![0; size];
        reader.read_exact(&mut bytes).await?;
        let raw = String::from_utf8(bytes)?;
        let request: Value = serde_json::from_str(&raw)?;
        if code != 0 {
            let response = if code == 200 && body.is_empty() {
                let ids: Vec<_> = request["changes"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|c| &c["id"])
                    .collect();
                json!({"batchId":request["batchId"],"applied":ids}).to_string()
            } else {
                body.to_owned()
            };
            reader.get_mut().write_all(format!("HTTP/1.1 {code} Test\r\nConnection: close\r\nRetry-After: 75\r\nContent-Length: {}\r\n\r\n{response}",response.len()).as_bytes()).await?;
        }
        Ok(raw)
    }

    async fn exchange(&self, patch: &str, code: u16, body: &str) -> Result<(String, Status)> {
        let sender = self.sender(patch)?;
        let batch = self.store.batch(patch.into()).await?.unwrap();
        let token = Secret::new("test-device".into());
        let (raw, status) =
            tokio::try_join!(self.reply(code, body), sender.post(batch, &token, 0))?;
        Ok((raw, status))
    }
}

#[tokio::test]
async fn lost_response_then_newer_edit_survives() -> Result<()> {
    let server = Server::new().await?;
    server.store.save(vec![item(1, 1)]).await?;
    let (first, status) = server.exchange("4.0", 0, "").await?;
    assert!(matches!(status, Status::RetryAt(_)));
    server.store.save(vec![item(1, 2)]).await?;
    assert_eq!(server.exchange("4.0", 200, "").await?.0, first);
    let next: Value = serde_json::from_str(&server.exchange("4.0", 200, "").await?.0)?;
    assert_eq!(next["changes"][0]["record"]["level"], 2);
    assert!(server.store.batch("4.0".into()).await?.is_none());
    Ok(())
}

#[tokio::test]
async fn restart_resends_same_batch_id() -> Result<()> {
    let mut server = Server::new().await?;
    server.store.save(vec![item(2, 1)]).await?;
    let first = server.exchange("4.0", 0, "").await?.0;
    server.store = Store::open(&server.paths).await?;
    assert_eq!(server.exchange("4.1", 200, "").await?.0, first);
    Ok(())
}

#[tokio::test]
async fn rejected_write_is_set_aside_whole() -> Result<()> {
    let server = Server::new().await?;
    server.store.save(vec![item(1, 1)]).await?;
    server.store.save(vec![item(2, 1), item(3, 1)]).await?;
    server.store.save(vec![item(4, 1)]).await?;
    let error = r#"{"index":2,"error":{"code":"INVALID_FIELD","path":"changes[2]","message":"Invalid change"}}"#;
    let first: Value = serde_json::from_str(&server.exchange("4", 400, error).await?.0)?;
    assert_eq!(server.rejected()?, 2);
    let next: Value = serde_json::from_str(&server.exchange("4", 200, "").await?.0)?;
    assert_ne!(first["batchId"], next["batchId"]);
    assert_eq!(
        next["changes"],
        json!([first["changes"][0], first["changes"][3]])
    );
    server.store.save(vec![item(2, 2)]).await?;
    server.exchange("4", 200, "").await?;
    assert_eq!(server.rejected()?, 1);
    Ok(())
}

#[tokio::test]
async fn swap_is_never_split() -> Result<()> {
    let server = Server::new().await?;
    assert!(server.store.save(vec![item(1, 1); 251]).await.is_err());
    server
        .store
        .save((1..=249).map(|id| item(id, 1)).collect())
        .await?;
    server.store.save(vec![item(250, 1), item(251, 1)]).await?;
    for expected in [249, 2] {
        let raw = server.exchange("4", 200, "").await?.0;
        assert_eq!(
            serde_json::from_str::<Value>(&raw)?["changes"]
                .as_array()
                .unwrap()
                .len(),
            expected
        );
    }
    Ok(())
}

#[tokio::test]
async fn oversized_write_is_retained_and_does_not_block_the_queue() -> Result<()> {
    let server = Server::new().await?;
    server.store.save(vec![item(1, 1), item(2, 1)]).await?;
    server.store.save(vec![item(3, 1)]).await?;
    let db = Connection::open(server.paths.data.join("state.db"))?;
    db.execute(
        "UPDATE outbox SET change_json = json_set(change_json,'$.padding',?1) WHERE seq <= 2",
        ["é".repeat(MAX_BYTES / 4)],
    )?;
    let raw = server.exchange("4", 200, "").await?.0;
    assert_eq!(
        serde_json::from_str::<Value>(&raw)?["changes"][0]["id"],
        "3"
    );
    assert_eq!(server.rejected()?, 2);
    Ok(())
}

#[tokio::test]
async fn invalid_responses_keep_the_batch() -> Result<()> {
    let server = Server::new().await?;
    server.store.save(vec![item(1, 1)]).await?;
    let (raw, state) = server
        .exchange("4", 200, r#"{"batchId":"other","applied":["1"]}"#)
        .await?;
    assert!(matches!(state, Status::RetryAt(_)));
    for index in ["", r#","index":1"#] {
        let error = format!(
            r#"{{"error":{{"code":"INVALID_FIELD","path":"$","message":"test-device"}}{index}}}"#
        );
        let (sent, status) = server.exchange("4", 400, &error).await?;
        assert_eq!(sent, raw);
        assert!(matches!(status, Status::Paused(_)));
        assert!(!format!("{status:?}").contains("test-device"));
    }
    assert_eq!(server.rejected()?, 0);
    assert!(
        Sender::new(
            server.store.clone(),
            &Url::parse("http://example.org")?,
            "4".into(),
            &server.tokens
        )
        .is_err()
    );
    Ok(())
}

#[tokio::test(start_paused = true)]
async fn unauthorized_pauses() -> Result<()> {
    let server = Server::new().await?;
    server.store.save(vec![item(1, 1)]).await?;
    let sender = server.sender("4")?;
    let mut status = sender.status();
    // Prevent Tokio from skipping straight to the HTTP timeout while the OS handles I/O.
    let clock = tokio::spawn(async {
        loop {
            tokio::task::yield_now().await
        }
    });
    let worker = tokio::spawn(sender.run());
    tokio::task::yield_now().await;
    advance(Duration::from_millis(499)).await;
    assert!(!status.has_changed()?);
    advance(Duration::from_millis(1)).await;
    let first = server.reply(401, "").await?;
    status.wait_for(|s| *s == Status::Unauthorized).await?;
    advance(Duration::from_secs(3600)).await;
    assert!(!status.has_changed()?);
    server
        .tokens
        .send_replace(Some(Secret::new("replacement".into())));
    tokio::task::yield_now().await;
    advance(Duration::from_millis(500)).await;
    for code in [429, 503] {
        assert_eq!(server.reply(code, "").await?, first);
        let state = status
            .wait_for(|s| matches!(s, Status::RetryAt(_)))
            .await?
            .clone();
        assert_eq!(
            state,
            Status::RetryAt(Instant::now() + Duration::from_secs(75))
        );
        advance(Duration::from_secs(75)).await;
    }
    assert_eq!(server.reply(200, "").await?, first);
    status.wait_for(|s| *s == Status::UpToDate).await?;
    drop(server.tokens);
    worker.await??;
    clock.abort();
    Ok(())
}

#[tokio::test(start_paused = true)]
async fn jitter_stays_inside_capped_exponential_windows() {
    for (attempt, ceiling) in [(0, 1), (1, 2), (5, 32), (6, 60), (100, 60)] {
        let Status::RetryAt(at) = retry(attempt, None) else {
            panic!()
        };
        let max = Duration::from_secs(ceiling);
        assert!((max / 2..=max).contains(&(at - Instant::now())));
    }
}

#[tokio::test]
async fn v1_queue_preserves_a_whole_write_at_the_byte_limit() -> Result<()> {
    use wuwakit_schema::{Change, DiffRequest, WOS_SCHEMA_VERSION};
    let dir = tempfile::tempdir()?;
    let paths = Paths::acquire(dir.path())?;
    let db = Connection::open(paths.data.join("state.db"))?;
    db.execute_batch(include_str!("../store/v1.sql"))?;
    let request = DiffRequest {
        schema_version: WOS_SCHEMA_VERSION,
        patch: "4".into(),
        batch_id: "0".repeat(32),
        changes: vec![
            Change::Upsert(item(2, 1).upsert),
            Change::Upsert(item(3, 1).upsert),
        ],
    };
    let padding = " ".repeat(MAX_BYTES - serde_json::to_vec(&request)?.len());
    for (write, change) in [
        (
            1,
            serde_json::to_string(&Change::Upsert(item(1, 1).upsert))?,
        ),
        (
            2,
            serde_json::to_string(&request.changes[0])?.replacen('{', &format!("{{{padding}"), 1),
        ),
        (2, serde_json::to_string(&request.changes[1])?),
    ] {
        db.execute(
            "INSERT INTO outbox (write_id,change_json) VALUES (?1,?2)",
            (vec![write as u8], change),
        )?;
    }
    let store = Store::open(&paths).await?;
    let first = store.batch("4".into()).await?.unwrap();
    assert_eq!(first.ids, ["1"]);
    store.acknowledge(first.id).await?;
    let second = store.batch("4".into()).await?.unwrap();
    assert_eq!(second.body.len(), MAX_BYTES);
    assert_eq!(second.ids, ["2", "3"]);
    Ok(())
}

#[tokio::test]
async fn oversized_rejection_pauses_without_discarding_changes() -> Result<()> {
    let server = Server::new().await?;
    server.store.save(vec![item(1, 1)]).await?;
    let (sent, status) = server.exchange("4", 400, &"x".repeat(65537)).await?;
    assert!(matches!(status, Status::Paused(_)));
    assert_eq!(server.rejected()?, 0);
    assert_eq!(server.store.batch("4".into()).await?.unwrap().body, sent);
    Ok(())
}

#[tokio::test]
async fn stale_schema_reclaims_batch() -> Result<()> {
    let server = Server::new().await?;
    server.store.save(vec![item(1, 1), item(2, 1)]).await?;
    let first = server.store.batch("4".into()).await?.unwrap();
    Connection::open(server.paths.data.join("state.db"))?.execute(
        "UPDATE outbox SET batch_body=json_set(batch_body,'$.schemaVersion',-1) WHERE batch_body IS NOT NULL", [])?;
    let next = server.store.batch("5".into()).await?.unwrap();
    assert_ne!(first.id, next.id);
    assert_eq!(next.ids, first.ids);
    let body: Value = serde_json::from_str(&next.body)?;
    assert_eq!(body["schemaVersion"], wuwakit_schema::WOS_SCHEMA_VERSION);
    assert_eq!(
        body["changes"],
        serde_json::from_str::<Value>(&first.body)?["changes"]
    );
    Ok(())
}

#[tokio::test]
async fn update_retries_current_writes_once() -> Result<()> {
    let server = Server::new().await?;
    for write in [
        vec![item(1, 1), item(2, 1)],
        vec![item(3, 1), item(4, 1)],
        vec![item(5, 1)],
    ] {
        server.store.save(write).await?;
        let batch = server.store.batch("4".into()).await?.unwrap();
        server.store.reject(batch.id, 0, "invalid".into()).await?;
    }
    server.store.save(vec![item(3, 2)]).await?;
    let db = Connection::open(server.paths.data.join("state.db"))?;
    db.execute("DELETE FROM items WHERE id='5'", [])?;
    db.execute("UPDATE settings SET app_version='old'", [])?;
    let store = Store::open(&server.paths).await?;
    let next = store.batch("4".into()).await?.unwrap();
    assert_eq!(next.ids, ["3", "1", "2", "4"]);
    store.reject(next.id, 1, "invalid".into()).await?;
    let store = Store::open(&server.paths).await?;
    assert_eq!(store.batch("4".into()).await?.unwrap().ids, ["3", "4"]);
    Ok(())
}

#[tokio::test]
async fn second_store_wakes_uploader() -> Result<()> {
    let server = Server::new().await?;
    let mut writes = server.store.writes();
    let writer = Store::open(&server.paths.clone()).await?;
    writer.save(vec![item(1, 1)]).await?;
    assert!(writes.has_changed()?);
    writes.borrow_and_update();
    writer.save(vec![item(1, 1)]).await?;
    assert!(!writes.has_changed()?);
    Ok(())
}

#[tokio::test(start_paused = true)]
async fn steady_scans_allow_upload() -> Result<()> {
    let server = Server::new().await?;
    server.store.save(vec![item(1, 1)]).await?;
    let sender = server.sender("4")?;
    let status = sender.status();
    let worker = tokio::spawn(sender.run());
    // Keep paused time under manual control while SQLite runs on its worker.
    let clock = tokio::spawn(async {
        loop {
            tokio::task::yield_now().await
        }
    });
    for level in 2..=11 {
        tokio::task::yield_now().await;
        advance(Duration::from_millis(100)).await;
        server.store.save(vec![item(1, level)]).await?;
        if status.has_changed()? {
            break;
        }
    }
    clock.abort();
    worker.abort();
    assert_eq!(*status.borrow(), Status::Sending);
    Ok(())
}
