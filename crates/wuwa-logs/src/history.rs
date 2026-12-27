//! One history response per bundle pool. The live contract still needs DESK-01.
use crate::log_url::{HistoryParams, HistoryUrl};
use reqwest::{Client, redirect::Policy};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fmt::Write, time::Duration};
use time::{PlainDateTime, UtcOffset, macros::format_description};
use wuwakit_schema::{
    ConvenePull,
    bundle::convene::{Convene, Server},
};

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum Error {
    #[error("Unknown Convene server.")]
    UnknownServer,
    #[error("Could not reach Convene history.")]
    Network,
    #[error("Convene history request rejected.")]
    Rejected,
    #[error("History link may have expired. Reopen Convene History in the game.")]
    PossiblyExpired,
    #[error("Invalid Convene history response.")]
    InvalidResponse,
}

/// An empty vector means the pool was queried successfully and had no pulls.
pub type PoolResults = BTreeMap<u8, Result<Vec<ConvenePull>, Error>>;

pub async fn fetch(history: &HistoryUrl, convene: &Convene) -> Result<PoolResults, Error> {
    fetch_from(history.params(), convene, Endpoint::History).await
}

enum Endpoint {
    History,
    #[cfg(test)]
    Loopback(u16),
}

async fn fetch_from(
    params: &HistoryParams,
    convene: &Convene,
    endpoint: Endpoint,
) -> Result<PoolResults, Error> {
    let server = convene
        .servers
        .iter()
        .find(|s| s.server_id == params.server_id)
        .ok_or(Error::UnknownServer)?;
    let url = match endpoint {
        Endpoint::History => "https://gmserver-api.aki-game2.net/gacha/record/query".to_owned(),
        #[cfg(test)]
        Endpoint::Loopback(port) => format!("http://127.0.0.1:{port}/gacha/record/query"),
    };
    let client = Client::builder()
        .https_only(matches!(endpoint, Endpoint::History))
        .redirect(Policy::none())
        .no_proxy()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| Error::Network)?;
    let mut results = BTreeMap::new();
    for pool in &convene.pools {
        if !results.is_empty() {
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
        let kind = pool.card_pool_type;
        results.insert(kind, query(&client, &url, params, server, kind).await);
    }
    Ok(results)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Request<'a> {
    card_pool_id: &'a str,
    card_pool_type: u8,
    language_code: &'a str,
    player_id: &'a str,
    record_id: &'a str,
    server_id: &'a str,
}

#[derive(Deserialize)]
struct Reply {
    code: i32,
    message: String,
    data: Vec<Row>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Row {
    card_pool_type: String,
    resource_id: u32,
    quality_level: u8,
    name: String,
    time: String,
}

async fn query(
    client: &Client,
    url: &str,
    params: &HistoryParams,
    server: &Server,
    kind: u8,
) -> Result<Vec<ConvenePull>, Error> {
    let response = client
        .post(url)
        .json(&Request {
            card_pool_id: &params.resources_id,
            card_pool_type: kind,
            language_code: &params.lang,
            player_id: &params.player_id,
            record_id: &params.record_id,
            server_id: &params.server_id,
        })
        .send()
        .await
        .map_err(|_| Error::Network)?;
    if !response.status().is_success() {
        return Err(Error::Rejected);
    }
    let reply: Reply = response.json().await.map_err(|e| {
        if e.is_decode() {
            Error::InvalidResponse
        } else {
            Error::Network
        }
    })?;
    if reply.code != 0 {
        // Only one tracker saw this combination. It may also mean another failure.
        if reply.code == -1 && reply.message == "请求游戏获取日志异常!" && reply.data.is_empty()
        {
            return Err(Error::PossiblyExpired);
        }
        return Err(Error::Rejected);
    }
    if reply
        .data
        .iter()
        .any(|row| row.name.contains(&params.player_id) || row.name.contains(&params.record_id))
    {
        return Err(Error::InvalidResponse);
    }
    normalize(reply.data, kind, server)
}

fn normalize(mut rows: Vec<Row>, kind: u8, server: &Server) -> Result<Vec<ConvenePull>, Error> {
    // When all times tie, only the tracker's newest-first convention is available.
    if rows
        .first()
        .zip(rows.last())
        .is_some_and(|(first, last)| first.time >= last.time)
    {
        rows.reverse();
    }
    rows.sort_by(|a, b| a.time.cmp(&b.time));
    let mut pulls: Vec<ConvenePull> = Vec::with_capacity(rows.len());
    for row in rows {
        if row.card_pool_type.parse::<u8>() != Ok(kind) || row.name.trim().is_empty() {
            return Err(Error::InvalidResponse);
        }
        let time_ordinal = match pulls.last() {
            Some(prev) if prev.raw_server_time == row.time => prev
                .time_ordinal
                .checked_add(1)
                .ok_or(Error::InvalidResponse)?,
            _ => 0,
        };
        let pulled_at = history_time(&row.time, server)?;
        let identity = format!(
            "{}|{}|{kind}|{}|{time_ordinal}",
            server.region, row.time, row.resource_id
        );
        let mut pull_hash = String::with_capacity(64);
        for byte in Sha256::digest(identity) {
            write!(pull_hash, "{byte:02x}").expect("writing to a String");
        }
        pulls.push(ConvenePull {
            pull_hash,
            card_pool_type: kind,
            resource_id: row.resource_id,
            name: row.name,
            quality_level: row.quality_level,
            raw_server_time: row.time,
            time_ordinal,
            server_region: server.region.clone(),
            pulled_at,
        });
    }
    Ok(pulls)
}

fn history_time(raw: &str, server: &Server) -> Result<i64, Error> {
    // Provisional until a fresh pull confirms whether history uses the server clock.
    let offset = UtcOffset::from_whole_seconds(i32::from(server.utc_offset_minutes) * 60)
        .map_err(|_| Error::UnknownServer)?;
    let local = PlainDateTime::parse(
        raw,
        format_description!("[year]-[month]-[day] [hour]:[minute]:[second]"),
    )
    .map_err(|_| Error::InvalidResponse)?;
    Ok(local.assume_offset(offset).unix_timestamp() * 1000)
}

#[cfg(test)]
mod tests;
