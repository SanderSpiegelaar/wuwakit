use super::*;
use crate::log_url::latest;
use serde_json::{Value, json};
use std::{
    collections::HashSet,
    fs,
    io::{Read, Seek},
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
};

const SUCCESS: &str = include_str!("../../tests/fixtures/response_success.json");
const EXPIRED: &str = include_str!("../../tests/fixtures/response_expired.json");
const EMPTY: &str = r#"{"code":0,"message":"ok","data":[]}"#;

fn history() -> HistoryUrl {
    let dir = tempfile::tempdir().unwrap();
    let logs = dir.path().join("Client/Saved/Logs");
    fs::create_dir_all(&logs).unwrap();
    fs::write(
        logs.join("Client.log"),
        include_bytes!("../../tests/fixtures/client_log.txt"),
    )
    .unwrap();
    latest(dir.path()).unwrap()
}

fn bundle(kinds: &[u8]) -> Convene {
    let pools: Vec<_> = kinds
        .iter()
        .map(|kind| {
            json!({
                "cardPoolType":kind,"name":"Fake","itemKind":"weapon","guarantee":"unknown"
            })
        })
        .collect();
    serde_json::from_value(json!({
        "pools":pools, "standardFiveStars":[],
        "servers":[{"serverId":"11111111111111111111111111111111","region":"Europe","utcOffsetMinutes":60}]
    })).unwrap()
}

async fn import(replies: &[(u8, &str)]) -> PoolResults {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = Endpoint::Loopback(listener.local_addr().unwrap().port());
    let history = history();
    let params = history.params();
    let convene = bundle(&replies.iter().map(|r| r.0).collect::<Vec<_>>());
    let serve = async {
        for &(kind, body) in replies {
            let (socket, _) = listener.accept().await.unwrap();
            let mut socket = BufReader::new(socket);
            let mut line = String::new();
            socket.read_line(&mut line).await.unwrap();
            assert!(line == "POST /gacha/record/query HTTP/1.1\r\n");
            let mut length = None;
            loop {
                line.clear();
                assert!(socket.read_line(&mut line).await.unwrap() > 0);
                if line == "\r\n" {
                    break;
                }
                if let Some(size) = line.to_ascii_lowercase().strip_prefix("content-length: ") {
                    length = Some(size.trim().parse::<usize>().unwrap());
                }
            }
            let mut bytes = vec![0; length.unwrap()];
            socket.read_exact(&mut bytes).await.unwrap();
            let sent: Value = serde_json::from_slice(&bytes).unwrap();
            assert!(
                sent == json!({
                    "cardPoolId":params.resources_id,"cardPoolType":kind,"languageCode":params.lang,
                    "playerId":params.player_id,"recordId":params.record_id,"serverId":params.server_id
                })
            );
            if body.is_empty() {
                continue;
            }
            if body == "truncated" {
                let reply = format!(
                    "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                    SUCCESS.len(),
                    &SUCCESS[..SUCCESS.len() / 2]
                );
                socket.write_all(reply.as_bytes()).await.unwrap();
                continue;
            }
            let status = if body == "redirect" {
                "307 Temporary Redirect\r\nLocation: http://127.0.0.1:1/other"
            } else {
                "200 OK"
            };
            let reply = format!(
                "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
                body.len()
            );
            socket.write_all(reply.as_bytes()).await.unwrap();
        }
    };
    let (result, ()) = tokio::time::timeout(Duration::from_secs(8), async {
        tokio::join!(fetch_from(params, &convene, endpoint), serve)
    })
    .await
    .unwrap();
    result.unwrap()
}

#[tokio::test]
async fn ten_pull_has_ten_distinct_hashes() {
    let results = import(&[(1, SUCCESS)]).await;
    let pulls = results[&1].as_ref().unwrap();
    let ten = &pulls[1..11];
    assert_eq!(
        ten.iter()
            .map(|p| &p.pull_hash)
            .collect::<HashSet<_>>()
            .len(),
        10
    );
    assert!(ten.iter().map(|p| p.time_ordinal).eq(0..10));
    assert_eq!(
        ten[0].pull_hash,
        "8e6e4ea7ca5f4e312336be8a4c098eefb6bdada92edaecfed4ff634781835c42"
    );
    assert_eq!(ten[0].raw_server_time, "2000-01-02 12:00:00");
    assert_eq!(ten[0].pulled_at, 946810800000);
    assert_eq!(ten[1].resource_id, 99999993);
    assert_eq!(pulls[11].time_ordinal, 0);
}

#[tokio::test]
async fn overlapping_imports_share_hashes() {
    let mut newer: Value = serde_json::from_str(SUCCESS).unwrap();
    let data = newer["data"].as_array_mut().unwrap();
    data.pop();
    data.reverse();
    let first = import(&[(1, SUCCESS)]).await;
    let next = import(&[(1, &newer.to_string())]).await;
    assert_eq!(
        first[&1].as_ref().unwrap()[1..],
        *next[&1].as_ref().unwrap()
    );
}

#[tokio::test]
async fn one_failed_pool_keeps_the_rest() {
    let results = import(&[(1, SUCCESS), (42, ""), (7, EMPTY)]).await;
    assert_eq!(results[&1].as_ref().unwrap().len(), 12);
    assert_eq!(results[&42], Err(Error::Network));
    assert_eq!(results[&7], Ok(vec![]));
}

#[tokio::test]
async fn expired_url_is_reported() {
    let other = EXPIRED.replace("请求游戏获取日志异常!", "other");
    let results = import(&[(2, EXPIRED), (3, &other)]).await;
    assert_eq!(results[&2], Err(Error::PossiblyExpired));
    assert_eq!(results[&3], Err(Error::Rejected));
}

#[tokio::test]
async fn unknown_server_is_rejected() {
    let mut convene = bundle(&[1]);
    convene.servers.clear();
    assert_eq!(fetch(&history(), &convene).await, Err(Error::UnknownServer));
}

#[tokio::test]
async fn truncated_body_is_a_network_error() {
    let results = import(&[(1, "truncated")]).await;
    assert_eq!(results[&1], Err(Error::Network));
}

#[tokio::test]
async fn rejects_redirects_and_invalid_pulls() {
    let bad_time = SUCCESS.replace("2000-01-03", "2000-02-31");
    let results = import(&[(7, "redirect"), (2, SUCCESS), (1, &bad_time)]).await;
    assert_eq!(results[&7], Err(Error::Rejected));
    assert_eq!(results[&2], Err(Error::InvalidResponse));
    assert_eq!(results[&1], Err(Error::InvalidResponse));
}

#[tokio::test]
async fn private_values_stay_out_of_errors_debug_and_traces() {
    let mut trace = tempfile::tempfile().unwrap();
    let subscriber = tracing_subscriber::fmt()
        .without_time()
        .with_ansi(false)
        .with_max_level(tracing::Level::TRACE)
        .with_writer(trace.try_clone().unwrap())
        .finish();
    let _guard = tracing::subscriber::set_default(subscriber);
    let history = history();
    let params = history.params();
    let rejected = json!({"code":-1,"message":history.expose(),"data":[]}).to_string();
    let echoed = SUCCESS.replace("Fake Resonator 5", history.expose());
    let results = import(&[(1, &echoed), (2, &rejected), (3, history.expose()), (4, "")]).await;
    tracing::info!(?history, ?params, ?results, "captured");
    for result in results.values() {
        let Err(error) = result else {
            panic!("unexpected success")
        };
        tracing::error!("{error} {error:?}");
    }
    trace.rewind().unwrap();
    let mut output = String::new();
    trace.read_to_string(&mut output).unwrap();
    assert!(output.contains("captured"));
    for secret in [history.expose(), &params.player_id, &params.record_id] {
        assert!(!output.contains(secret));
    }
}
