//! Read a temporary Convene URL without persisting it.
use crate::{Error, locate};
use std::{
    fmt,
    fs::File,
    io::{self, Read, Seek, SeekFrom},
    path::Path,
};
use url::{Url, form_urlencoded};

const CLIENT: &str = "Client/Saved/Logs/Client.log";
const WEBVIEW: &str =
    "Client/Binaries/Win64/ThirdParty/KrPcSdk_Global/KRSDKRes/KRSDKWebView/debug.log";

pub struct HistoryUrl {
    url: Url,
    params: HistoryParams,
}

pub struct HistoryParams {
    pub server_id: String,
    pub player_id: String,
    pub record_id: String,
    pub resources_id: String,
    pub lang: String,
}

impl fmt::Debug for HistoryUrl {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("[REDACTED]")
    }
}

impl fmt::Debug for HistoryParams {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("[REDACTED]")
    }
}

impl HistoryUrl {
    pub fn params(&self) -> &HistoryParams {
        &self.params
    }

    pub fn expose(&self) -> &str {
        self.url.as_str()
    }

    fn parse(bytes: &[u8]) -> Option<Self> {
        let raw = std::str::from_utf8(bytes).ok()?;
        let url = Url::parse(raw).ok()?;
        let host = "aki-gm-resources-oversea.aki-game.net";
        // Check the literal authority too, since URL parsing normalizes empty userinfo.
        if url.scheme() != "https"
            || url.host_str() != Some(host)
            || raw.strip_prefix("https://")?.split_once('/')?.0 != host
            || url.path() != "/aki/gacha/index.html"
            || url.query().is_some()
        {
            return None;
        }
        let query = url.fragment()?.strip_prefix("/record?")?;
        let mut fields = [const { None }; 5];
        for (key, value) in form_urlencoded::parse(query.as_bytes()) {
            let index = match key.as_ref() {
                "svr_id" => 0,
                "player_id" => 1,
                "record_id" => 2,
                "resources_id" => 3,
                "lang" => 4,
                _ => continue,
            };
            if value.is_empty() || fields[index].replace(value.into_owned()).is_some() {
                return None;
            }
        }
        let [server, player, record, resources, lang] = fields;
        Some(Self {
            url,
            params: HistoryParams {
                server_id: server?,
                player_id: player?,
                record_id: record?,
                resources_id: resources?,
                lang: lang?,
            },
        })
    }
}

/// Last occurrence in the most recently modified matching log. Client wins ties.
/// Unrelated writes may change that ordering. The two logs have no shared clock.
pub fn latest(folder: &Path) -> Result<HistoryUrl, Error> {
    let root = locate::game_folder(folder)?;
    let mut newest = None;
    let mut error = Error::NoHistory;
    for name in [CLIENT, WEBVIEW] {
        // File::open shares read, write and delete by default, including during rotation.
        // https://doc.rust-lang.org/std/os/windows/fs/trait.OpenOptionsExt.html#tymethod.share_mode
        let mut file = match File::open(root.join(name)) {
            Ok(file) => file,
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(_) => {
                error = Error::ReadLog;
                continue;
            }
        };
        let result = file.metadata().and_then(|meta| {
            let modified = meta.modified()?;
            Ok((modified, scan(&mut file, meta.len(), name == CLIENT)?))
        });
        match result {
            Ok((time, Some(history))) if newest.as_ref().is_none_or(|(t, _)| time > *t) => {
                newest = Some((time, history))
            }
            Err(_) => error = Error::ReadLog,
            _ => {}
        }
    }
    newest.map(|(_, history)| history).ok_or(error)
}

// Overlap blocks so a URL spanning the boundary can be parsed in one piece.
// shortcut: URLs over 8 KiB are ignored, revisit if the live contract needs more.
const BLOCK: usize = 64 * 1024;
const MAX_URL: usize = 8192;

fn scan(file: &mut File, len: u64, client: bool) -> io::Result<Option<HistoryUrl>> {
    let mut buffer = vec![0; BLOCK + MAX_URL];
    let mut end = len;
    while end > 0 {
        let start = end.saturating_sub(BLOCK as u64);
        let size = (len - start).min(buffer.len() as u64) as usize;
        let bytes = &mut buffer[..size];
        file.seek(SeekFrom::Start(start))?;
        file.read_exact(bytes)?;
        let limit = (end - start) as usize;
        let plain = last_match(bytes, limit);
        if client {
            for b in &mut *bytes {
                *b ^= if *b & 1 == 1 { 0xA5 } else { 0xEF };
            }
            if let Some((pos, decoded)) = last_match(bytes, limit)
                && plain.as_ref().is_none_or(|(offset, _)| pos > *offset)
            {
                return Ok(Some(decoded));
            }
        }
        if let Some((_, history)) = plain {
            return Ok(Some(history));
        }
        end = start;
    }
    Ok(None)
}

fn last_match(bytes: &[u8], limit: usize) -> Option<(usize, HistoryUrl)> {
    bytes[..limit].iter().enumerate().rev().find_map(|(i, &b)| {
        if b != b'h' || !bytes[i..].starts_with(b"https://") {
            return None;
        }
        let tail = &bytes[i..];
        // A URL without a terminator may still be half written, so skip it.
        let end = tail.iter().take(MAX_URL + 1).position(|b| {
            b.is_ascii_whitespace()
                || b.is_ascii_control()
                || matches!(
                    b,
                    b'"' | b'\'' | b'<' | b'>' | b'\\' | b',' | b'}' | b']' | b')'
                )
        })?;
        Some((i, HistoryUrl::parse(&tail[..end])?))
    })
}
