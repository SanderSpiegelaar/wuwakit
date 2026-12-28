//! Only startup can publish a patch. A capture borrows the same Patch for its entire run.
use crate::{paths::Paths, store::Store};
use anyhow::{Context, Result, anyhow, ensure};
use reqwest::{Client, Url};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    time::Duration,
};
use wuwakit_schema::{
    GameDataBundle, LatestManifest, ScannerManifest, parse_bundle, parse_manifest,
};
use wuwakit_vision::{
    model_store,
    ocr::{OCR_NAME, Ocr},
};

const INDEX_LIMIT: usize = 64 * 1024;
const DATA_LIMIT: usize = 64 * 1024 * 1024;
const OWNER: &str = ".wuwakit-patch";
const INDEX: &str = "latest.json";
const DATA: &str = "game-data.json";
const SCANNER: &str = "scanner-manifest.json";
const MODEL: &str = "ocr.onnx";

pub struct Patch {
    pub version: String,
    pub bundle: GameDataBundle,
    pub scanner: Option<ScannerManifest>,
    info: LatestManifest,
    dir: PathBuf,
}

impl Patch {
    /// Call on the Watch Mode worker when capture starts.
    pub fn load_ocr(&self) -> Result<Ocr> {
        let scanner = self
            .scanner
            .as_ref()
            .context("Watch Mode needs a scanner manifest for this patch")?;
        let model = scanner
            .models
            .iter()
            .find(|m| m.name == OCR_NAME)
            .context("Watch Mode needs the English OCR model")?;
        let url = checked_url(&model.url)?;
        let path = self.dir.join(MODEL);
        model_store::ensure(&path, url.as_str(), &model.sha256)?;
        Ocr::load(&path, &model.sha256).map_err(|e| anyhow!("{e}"))
    }
}

impl Paths {
    /// Await on Tokio. All callers share one patch. After a failure the next call tries again.
    pub async fn patch_data(&self, base: Option<&Url>) -> Result<&Patch> {
        self.patch.get_or_try_init(|| start(self, base)).await
    }
}

fn valid_version(version: &str) -> bool {
    let Some((patch, revision)) = version.split_once('-') else {
        return false;
    };
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    version.len() <= 64
        && patch.split('.').count() == 3
        && patch.split('.').all(digits)
        && digits(revision)
        && !revision.starts_with('0')
}

fn checked_url(value: &str) -> Result<Url> {
    let url = Url::parse(value)?;
    let local = cfg!(any(test, debug_assertions))
        && url.scheme() == "http"
        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    ensure!(
        (url.scheme() == "https" || local) && url.username().is_empty() && url.password().is_none(),
        "Invalid patch URL"
    );
    Ok(url)
}

async fn get(client: &Client, url: &str, limit: usize) -> Result<Vec<u8>> {
    let mut response = client
        .get(checked_url(url)?)
        .send()
        .await?
        .error_for_status()?;
    ensure!(response.status() == 200, "Unexpected patch response");
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        ensure!(
            chunk.len() <= limit - bytes.len(),
            "Patch download too large"
        );
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn read(path: &Path, limit: usize) -> Result<Vec<u8>> {
    ensure!(path.symlink_metadata()?.is_file(), "Expected a patch file");
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= limit, "Patch file too large");
    Ok(bytes)
}

fn sha256(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        use std::fmt::Write;
        write!(s, "{byte:02x}").unwrap();
    }
    s
}

fn verified(bytes: Vec<u8>, hash: &str) -> Result<String> {
    ensure!(
        sha256(&bytes).eq_ignore_ascii_case(hash),
        "Patch SHA-256 mismatch"
    );
    Ok(String::from_utf8(bytes)?)
}

fn index(bytes: &[u8]) -> Result<LatestManifest> {
    let info: LatestManifest = serde_json::from_slice(bytes)?;
    ensure!(valid_version(&info.version), "Invalid patch version");
    ensure!(
        info.manifest_url.is_some() == info.manifest_hash.is_some(),
        "Incomplete scanner metadata"
    );
    Ok(info)
}

fn cached(root: &Path, version: &str) -> Result<Patch> {
    ensure!(valid_version(version), "Invalid cached version");
    load(root.join(version), version)
}

fn load(dir: PathBuf, version: &str) -> Result<Patch> {
    ensure!(dir.symlink_metadata()?.is_dir(), "Invalid patch directory");
    ensure!(
        read(&dir.join(OWNER), 64)? == version.as_bytes(),
        "Invalid patch marker"
    );
    let info = index(&read(&dir.join(INDEX), INDEX_LIMIT)?)?;
    ensure!(info.version == version, "Cached version mismatch");
    let data = verified(read(&dir.join(DATA), DATA_LIMIT)?, &info.game_data_hash)?;
    let bundle = parse_bundle(&data).map_err(|e| anyhow!("Invalid game data: {e:?}"))?;
    let scanner = if let Some(hash) = &info.manifest_hash {
        let json = verified(read(&dir.join(SCANNER), DATA_LIMIT)?, hash)?;
        Some(parse_manifest(&json, &bundle).map_err(|e| anyhow!("Invalid scanner data: {e:?}"))?)
    } else {
        None
    };
    Ok(Patch {
        version: info.version.clone(),
        bundle,
        scanner,
        info,
        dir,
    })
}

fn write(path: &Path, bytes: &[u8]) -> Result<()> {
    let mut file = fs::File::create_new(path)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    Ok(())
}

// Stage on the same filesystem and verify the bytes on disk before publishing.
async fn update(root: &Path, base: &Url, current: Option<&Patch>) -> Result<Option<Patch>> {
    let client = Client::builder()
        // Sizes are limited, so a slow connection may take longer in total.
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::none())
        .build()?;
    let bytes = get(
        &client,
        base.join("/api/manifest/latest")?.as_str(),
        INDEX_LIMIT,
    )
    .await?;
    let info = index(&bytes)?;
    // A published version can gain a scanner manifest later. A new address alone changes nothing.
    let same = |p: &Patch| {
        p.version == info.version
            && p.info.game_data_hash == info.game_data_hash
            && p.info.manifest_hash == info.manifest_hash
    };
    if current.is_some_and(same) {
        return Ok(None);
    }
    if let Ok(patch) = cached(root, &info.version)
        && same(&patch)
    {
        return Ok(Some(patch));
    }
    let data = get(&client, &info.game_data_url, DATA_LIMIT).await?;
    let scanner = match &info.manifest_url {
        Some(url) => Some(get(&client, url, DATA_LIMIT).await?),
        None => None,
    };
    let staging = tempfile::Builder::new()
        .prefix(&format!(".stage-{}-", info.version))
        .tempdir_in(root)?;
    let stage = staging.path();
    write(&stage.join(OWNER), info.version.as_bytes())?;
    write(&stage.join(INDEX), &bytes)?;
    write(&stage.join(DATA), &data)?;
    if let Some(scanner) = scanner {
        write(&stage.join(SCANNER), &scanner)?;
    }
    let mut patch = load(stage.to_owned(), &info.version)?;
    let dir = root.join(&info.version);
    let exists = dir.symlink_metadata().is_ok();
    ensure!(
        !exists || owned_patch(&dir)?,
        "Refusing to replace a patch directory WuWaKit does not own"
    );
    let stage = staging.keep();
    if exists {
        // Move the old copy aside. `restore` brings it back if the next step does not happen.
        let mut aside = stage.clone().into_os_string();
        aside.push("-old");
        fs::rename(&dir, aside)?;
    }
    fs::rename(stage, &dir)?;
    patch.dir = dir;
    Ok(Some(patch))
}

/// A model download that never finished: `.tmp` and six random characters, as `tempfile` names it.
fn partial(name: &str) -> bool {
    name.strip_prefix(".tmp")
        .is_some_and(|id| id.len() == 6 && id.bytes().all(|b| b.is_ascii_alphanumeric()))
}

/// Whether a folder may be moved aside. A damaged marker still counts, or the patch could never
/// be repaired. Deleting needs an intact one, see `remove_patch`.
fn owned_patch(dir: &Path) -> Result<bool> {
    if !dir.symlink_metadata()?.is_dir() {
        return Ok(false);
    }
    // A cleanup that stopped after the marker left an empty folder.
    Ok(fs::read_dir(dir)?.next().is_none()
        || dir
            .join(OWNER)
            .symlink_metadata()
            .is_ok_and(|m| m.is_file()))
}

fn remove_patch(dir: &Path, version: &str) -> Result<()> {
    ensure!(
        dir.symlink_metadata()?.is_dir() && valid_version(version),
        "Invalid patch directory"
    );
    let mut files = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name();
        ensure!(
            entry.file_type()?.is_file()
                && ([DATA, SCANNER, MODEL, INDEX, OWNER]
                    .iter()
                    .any(|n| name == *n)
                    || name.to_str().is_some_and(partial)),
            "Unrecognized patch contents"
        );
        files.push(name);
    }
    // An empty folder is a cleanup that stopped after the marker.
    if !files.is_empty() {
        ensure!(
            read(&dir.join(OWNER), 64)? == version.as_bytes(),
            "Invalid patch marker"
        );
        files.retain(|name| name != OWNER);
        for name in files {
            fs::remove_file(dir.join(name))?;
        }
        fs::remove_file(dir.join(OWNER))?;
    }
    fs::remove_dir(dir)?;
    Ok(())
}

/// The version in a staging folder's name, and whether it holds a copy that was moved aside.
fn staged(name: &str) -> Option<(&str, bool)> {
    let name = name.strip_prefix(".stage-")?;
    let old = name.strip_suffix("-old");
    let (version, _) = old.unwrap_or(name).rsplit_once('-')?;
    valid_version(version).then_some((version, old.is_some()))
}

/// Undo a switch that stopped after moving the old copy aside.
fn restore(root: &Path) -> Result<()> {
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        if let Some((version, true)) = entry.file_name().to_str().and_then(staged)
            && root.join(version).symlink_metadata().is_err()
            && load(entry.path(), version).is_ok()
        {
            fs::rename(entry.path(), root.join(version))?;
        }
    }
    Ok(())
}

fn prune(root: &Path, active: &str, previous: Option<&str>) -> Result<()> {
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };
        let (version, unused) = match staged(name) {
            // Never delete a copy that could not be moved back yet.
            Some((version, old)) => (version, !old || root.join(version).is_dir()),
            None => (name, name != active && Some(name) != previous),
        };
        if valid_version(version) && unused && entry.file_type()?.is_dir() {
            let _ = remove_patch(&entry.path(), version);
        }
    }
    Ok(())
}

async fn start(paths: &Paths, base: Option<&Url>) -> Result<Patch> {
    let store = Store::open(paths).await?;
    let root = paths.data.join("patches");
    fs::create_dir_all(&root)?;
    ensure!(root.symlink_metadata()?.is_dir(), "Invalid patch cache");
    if restore(&root).is_err() {
        tracing::warn!("Patch cache recovery failed");
    }
    let (active, previous) = store.versions().await?;
    let current = active
        .as_deref()
        .and_then(|v| cached(&root, v).ok())
        .or_else(|| previous.as_deref().and_then(|v| cached(&root, v).ok()));
    let next = match base {
        Some(url) => update(&root, url, current.as_ref()).await,
        None => Ok(None),
    };
    let next = match next {
        Err(_) if current.is_some() => {
            tracing::warn!("Patch update failed, using verified cache");
            if restore(&root).is_err() {
                tracing::warn!("Patch cache recovery failed");
            }
            None
        }
        result => result?,
    };
    let keep = match (&next, &current) {
        (Some(next), Some(old)) if next.version != old.version => Some(old.version.clone()),
        // Refreshing the same version leaves the rollback version alone.
        (_, Some(old)) => previous.clone().filter(|v| *v != old.version),
        _ => None,
    };
    let patch = next
        .as_ref()
        .or(current.as_ref())
        .context("No cached patch")?;
    if (active.as_ref() != Some(&patch.version) || previous != keep)
        && let Err(error) = store.activate(patch.version.clone(), keep.clone()).await
    {
        if let Some(current) = current {
            tracing::warn!(%error, "Patch activation failed, using verified cache");
            return Ok(current);
        }
        return Err(error);
    }
    if prune(&root, &patch.version, keep.as_deref()).is_err() {
        tracing::warn!("Patch cache cleanup failed");
    }
    next.or(current).context("No cached patch")
}

#[cfg(test)]
mod tests;
