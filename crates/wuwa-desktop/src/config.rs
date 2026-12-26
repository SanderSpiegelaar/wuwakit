use anyhow::{Context, Result, bail};
use reqwest::Url;
use std::path::Path;
use tracing_subscriber::EnvFilter;

pub struct Config {
    pub sync_base: Option<Url>,
    pub asset_cdn: Url,
    #[cfg(debug_assertions)]
    pub dev_sync_token: Option<crate::logging::Secret>,
}

pub fn load() -> Result<(Config, EnvFilter)> {
    read(
        cfg!(debug_assertions),
        Path::new(env!("CARGO_MANIFEST_DIR")).join(".env").as_path(),
        option_env!("WUWAKIT_SYNC_BASE_URL").unwrap_or(""),
        option_env!("WUWAKIT_ASSET_CDN_URL").unwrap_or("https://cdn.wuwakit.com"),
    )
}

fn read(debug: bool, path: &Path, sync: &str, cdn: &str) -> Result<(Config, EnvFilter)> {
    let mut sync = sync.to_owned();
    let mut cdn = cdn.to_owned();
    let mut filter = EnvFilter::new("info");
    #[cfg(debug_assertions)]
    let mut dev_sync_token = None;
    if debug {
        match dotenvy::from_path_iter(path) {
            Ok(lines) => {
                for line in lines {
                    // dotenvy parse errors include the input, which can contain a token.
                    let (name, value) =
                        line.map_err(|_| anyhow::anyhow!("Invalid desktop .env entry"))?;
                    match name.as_str() {
                        "WUWAKIT_SYNC_BASE_URL" => sync = value,
                        "WUWAKIT_ASSET_CDN_URL" => cdn = value,
                        "RUST_LOG" if !value.is_empty() => {
                            filter = EnvFilter::try_new(value)
                                .map_err(|_| anyhow::anyhow!("Invalid RUST_LOG"))?
                        }
                        #[cfg(debug_assertions)]
                        "WUWAKIT_DEV_SYNC_TOKEN" if !value.is_empty() => {
                            dev_sync_token = Some(crate::logging::Secret::new(value))
                        }
                        _ => {}
                    }
                }
            }
            Err(dotenvy::Error::Io(e)) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => bail!("Cannot read desktop .env"),
        }
    }
    let base = |value: &str, name: &str| -> Result<Url> {
        let url = Url::parse(value).with_context(|| format!("Invalid {name}"))?;
        let local = debug
            && url.scheme() == "http"
            && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if !(url.scheme() == "https" || local)
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            bail!("Invalid {name} base URL");
        }
        Ok(url)
    };
    Ok((
        Config {
            sync_base: (!sync.is_empty())
                .then(|| base(&sync, "WUWAKIT_SYNC_BASE_URL"))
                .transpose()?,
            asset_cdn: base(&cdn, "WUWAKIT_ASSET_CDN_URL")?,
            #[cfg(debug_assertions)]
            dev_sync_token,
        },
        filter,
    ))
}

#[test]
fn release_config_ignores_env_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(".env");
    std::fs::write(
        &path,
        "WUWAKIT_SYNC_BASE_URL=http://localhost:3211\nWUWAKIT_ASSET_CDN_URL=https://dev.example\n",
    )
    .unwrap();
    let load = |debug| read(debug, &path, "https://sync.example", "https://cdn.example");
    let (release, _) = load(false).unwrap();
    assert_eq!(release.sync_base.unwrap().as_str(), "https://sync.example/");
    assert_eq!(release.asset_cdn.as_str(), "https://cdn.example/");
    let (dev, _) = load(true).unwrap();
    assert_eq!(dev.sync_base.unwrap().as_str(), "http://localhost:3211/");
    assert_eq!(dev.asset_cdn.as_str(), "https://dev.example/");
    std::fs::write(&path, "invalid line").unwrap();
    assert!(load(false).is_ok());
    assert!(load(true).is_err());
}

#[test]
fn unsafe_urls_are_rejected() {
    let missing = Path::new("/nonexistent/.env");
    let accepts = |debug, url| read(debug, missing, url, "https://cdn.example").is_ok();
    assert!(accepts(true, "http://localhost:3211"));
    assert!(!accepts(false, "http://localhost:3211"));
    for url in [
        "http://sync.example",
        "https://user:pass@sync.example",
        "https://sync.example/?token=x",
        "https://sync.example/#x",
    ] {
        assert!(!accepts(true, url), "{url}");
    }
}

#[test]
fn env_file_error_hides_the_token() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(".env");
    std::fs::write(&path, "WUWAKIT_DEV_SYNC_TOKEN='private-token").unwrap();
    let error = read(true, &path, "", "https://cdn.example").err().unwrap();
    assert!(!format!("{error:?}").contains("private"));
}
