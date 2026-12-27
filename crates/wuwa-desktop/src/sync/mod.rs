//! Run one sender per paired store on the desktop Tokio runtime.
use std::time::{Duration, SystemTime};

use anyhow::{Result, ensure};
use reqwest::{Client, StatusCode, Url, header, redirect};
use tokio::{
    sync::watch,
    time::{Instant, sleep_until},
};
use wuwakit_schema::{DiffError, DiffResponse};

use crate::{
    logging::Secret,
    store::{Store, outbox::Batch},
};

pub trait TokenSource {
    /// Publish a replacement after pairing, or None when unpaired.
    fn tokens(&self) -> watch::Receiver<Option<Secret>>;
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Status {
    Unpaired,
    UpToDate,
    Sending,
    RetryAt(Instant),
    Unauthorized,
    Paused(String),
}

pub struct Sender {
    store: Store,
    patch: String,
    endpoint: Url,
    client: Client,
    tokens: watch::Receiver<Option<Secret>>,
    writes: watch::Receiver<()>,
    status: watch::Sender<Status>,
}

impl Sender {
    pub fn new(store: Store, base: &Url, patch: String, source: &impl TokenSource) -> Result<Self> {
        let local = base.scheme() == "http"
            && matches!(base.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        ensure!(
            (base.scheme() == "https" || local)
                && base.username().is_empty()
                && base.password().is_none()
                && base.query().is_none()
                && base.fragment().is_none(),
            "Invalid sync base URL"
        );
        Ok(Self {
            endpoint: base.join("/api/sync/diff")?,
            client: Client::builder()
                .redirect(redirect::Policy::none())
                .timeout(Duration::from_secs(30))
                .build()?,
            patch,
            tokens: source.tokens(),
            status: watch::Sender::new(Status::Unpaired),
            writes: store.writes(),
            store,
        })
    }

    pub fn status(&self) -> watch::Receiver<Status> {
        self.status.subscribe()
    }

    /// Ends when the credential source closes or a local database operation fails.
    pub async fn run(mut self) -> Result<()> {
        let mut tokens = self.tokens.clone();
        loop {
            let token = tokens
                .borrow_and_update()
                .as_ref()
                .map(|s| Secret::new(s.expose().to_owned()));
            if let Some(token) = token {
                tokio::select! {
                    biased;
                    changed = tokens.changed() => {
                        if changed.is_err() { return Ok(()) }
                        continue;
                    }
                    result = self.drain(&token) => result?,
                }
            } else {
                self.status.send_replace(Status::Unpaired);
            }
            if tokens.changed().await.is_err() {
                return Ok(());
            }
        }
    }

    async fn drain(&mut self, token: &Secret) -> Result<()> {
        self.writes.mark_changed();
        let mut failures = 0;
        loop {
            if failures == 0 {
                while self.writes.has_changed()? {
                    self.writes.borrow_and_update();
                    tokio::select! {
                        _ = self.writes.changed() => self.writes.mark_changed(),
                        _ = tokio::time::sleep(Duration::from_millis(500)) => break,
                    }
                }
            }
            let Some(batch) = self.store.batch(self.patch.clone()).await? else {
                self.status.send_replace(Status::UpToDate);
                self.writes.changed().await?;
                self.writes.mark_changed();
                continue;
            };
            self.status.send_replace(Status::Sending);
            let state = self.post(batch, token, failures).await?;
            match state {
                Status::Sending => failures = 0,
                Status::RetryAt(until) => {
                    self.status.send_replace(state);
                    failures += 1;
                    sleep_until(until).await;
                }
                _ => {
                    self.status.send_replace(state);
                    return Ok(());
                }
            }
        }
    }

    async fn post(&self, batch: Batch, token: &Secret, failures: u32) -> Result<Status> {
        let response = self
            .client
            .post(self.endpoint.clone())
            .bearer_auth(token.expose())
            .header(header::CONTENT_TYPE, "application/json")
            .body(batch.body)
            .send()
            .await;
        let mut response = match response {
            Ok(response) => response,
            Err(e) if e.is_builder() => return Ok(Status::Unauthorized),
            Err(_) => return Ok(retry(failures, None)),
        };
        let status = response.status();
        match status {
            StatusCode::UNAUTHORIZED => return Ok(Status::Unauthorized),
            StatusCode::OK | StatusCode::BAD_REQUEST => {}
            code if code.is_server_error() || code == StatusCode::TOO_MANY_REQUESTS => {
                return Ok(retry(failures, response.headers().get(header::RETRY_AFTER)));
            }
            _ => {
                return Ok(Status::Paused(format!(
                    "Sync returned HTTP {}",
                    status.as_u16()
                )));
            }
        }
        let mut body = Vec::new();
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) if body.len() + chunk.len() <= 64 * 1024 => {
                    body.extend_from_slice(&chunk)
                }
                Ok(None) => break,
                _ if status == StatusCode::BAD_REQUEST => {
                    return Ok(Status::Paused("Unreadable sync rejection".into()));
                }
                _ => return Ok(retry(failures, None)),
            }
        }
        if status == StatusCode::OK {
            let Ok(receipt) = serde_json::from_slice::<DiffResponse>(&body) else {
                return Ok(retry(failures, None));
            };
            if receipt.batch_id != batch.id || receipt.applied != batch.ids {
                return Ok(retry(failures, None));
            }
            self.store.acknowledge(batch.id).await?;
        } else {
            let Ok(error) = serde_json::from_slice::<DiffError>(&body) else {
                return Ok(Status::Paused("Invalid sync rejection".into()));
            };
            let reason = error.error.message.replace(token.expose(), "[REDACTED]");
            let Some(index) = error.index.filter(|&i| i < batch.ids.len()) else {
                return Ok(Status::Paused(reason));
            };
            self.store.reject(batch.id, index, reason).await?;
        }
        Ok(Status::Sending)
    }
}

fn retry(failures: u32, header: Option<&header::HeaderValue>) -> Status {
    let ceiling = (1000_u64 << failures.min(6)).min(60_000);
    let jitter = Duration::from_millis(rand::random_range(ceiling / 2..=ceiling));
    let requested = header
        .and_then(|v| v.to_str().ok())
        .and_then(|v| {
            v.parse().map(Duration::from_secs).ok().or_else(|| {
                httpdate::parse_http_date(v)
                    .ok()?
                    .duration_since(SystemTime::now())
                    .ok()
            })
        })
        .unwrap_or_default();
    let now = Instant::now();
    match now.checked_add(jitter.max(requested)) {
        Some(until) => Status::RetryAt(until),
        None => Status::Paused("Retry-After exceeds clock range".into()),
    }
}

#[cfg(test)]
mod tests;
