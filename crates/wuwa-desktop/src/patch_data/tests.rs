use super::*;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt},
    net::TcpListener,
};

const BUNDLE: &[u8] = include_bytes!("../../../../tests/golden/bundle/valid.json");
const FUTURE: &[u8] = include_bytes!("../../../../tests/golden/bundle/newer-schema.json");
const MANIFEST: &str = include_str!("../../../../tests/golden/manifest/valid.json");
const FIRST: &str = "4.0.8-1";
const SECOND: &str = "4.0.8-2";
const THIRD: &str = "4.0.8-3";

enum Reply {
    Bundle,
    Scanner,
    Interrupted,
    WrongHash,
}
use Reply::*;

async fn serve<'a>(
    paths: &'a Paths,
    version: &str,
    data: &[u8],
    reply: Reply,
    expected: &[&str],
) -> Result<&'a Patch> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let base = Url::parse(&format!("http://{}/", listener.local_addr()?))?;
    // No address of this server in here: its hash must stay equal between two starts.
    let manifest = MANIFEST.replace("\"ocr\"", &format!("\"{OCR_NAME}\""));
    let scanner = matches!(reply, Scanner);
    let info = LatestManifest {
        version: version.into(),
        game_data_url: format!("{base}data"),
        game_data_hash: if matches!(reply, WrongHash) {
            "0".repeat(64)
        } else {
            sha256(data)
        },
        manifest_url: scanner.then(|| format!("{base}scanner")),
        manifest_hash: scanner.then(|| sha256(manifest.as_bytes())),
    };
    let index = serde_json::to_vec(&info)?;
    let mut requests = Vec::new();
    let result = tokio::select! {
        result = paths.patch_data(Some(&base)) => result,
        _ = async {
            loop {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = String::new();
                tokio::io::BufReader::new(&mut socket).read_line(&mut request).await.unwrap();
                let path = request.split_whitespace().nth(1).unwrap();
                requests.push(path.to_owned());
                let body = match path {
                    "/api/manifest/latest" => index.as_slice(),
                    "/data" => data,
                    "/scanner" => manifest.as_bytes(),
                    _ => panic!("unexpected request {path}"),
                };
                let size = body.len() + usize::from(matches!(reply, Interrupted) && path == "/data");
                socket.write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {size}\r\nConnection: close\r\n\r\n").as_bytes()).await.unwrap();
                socket.write_all(body).await.unwrap();
                socket.shutdown().await.unwrap();
            }
        } => unreachable!(),
        _ = tokio::time::sleep(Duration::from_secs(5)) => panic!("startup stalled"),
    };
    assert_eq!(requests, expected);
    result
}

const FILES: &[&str] = &["/api/manifest/latest", "/data"];

async fn install(local: &Path, version: &str) -> Result<()> {
    let paths = Paths::acquire(local)?;
    let patch = serve(&paths, version, BUNDLE, Bundle, FILES).await?;
    assert_eq!(patch.version, version);
    assert_eq!(patch.bundle.patch, "test");
    assert!(
        patch
            .load_ocr()
            .err()
            .unwrap()
            .to_string()
            .contains("scanner manifest")
    );
    Ok(())
}

#[tokio::test]
async fn interrupted_download_keeps_old_version() -> Result<()> {
    let local = tempfile::tempdir()?;
    install(local.path(), FIRST).await?;
    let paths = Paths::acquire(local.path())?;
    let patch = serve(&paths, SECOND, BUNDLE, Interrupted, FILES).await?;
    assert_eq!(patch.version, FIRST);
    assert_eq!(
        Store::open(&paths).await?.versions().await?,
        (Some(FIRST.into()), None)
    );
    Ok(())
}

#[tokio::test]
async fn wrong_hash_is_rejected() -> Result<()> {
    let local = tempfile::tempdir()?;
    let paths = Paths::acquire(local.path())?;
    let err = serve(&paths, FIRST, BUNDLE, WrongHash, FILES)
        .await
        .err()
        .unwrap();
    assert!(err.to_string().contains("SHA-256"));
    assert_eq!(Store::open(&paths).await?.versions().await?, (None, None));
    let patch = serve(&paths, FIRST, BUNDLE, Bundle, FILES).await?;
    assert_eq!(patch.version, FIRST);
    Ok(())
}

#[tokio::test]
async fn unsupported_schema_is_rejected() -> Result<()> {
    let local = tempfile::tempdir()?;
    let paths = Paths::acquire(local.path())?;
    let err = serve(&paths, FIRST, FUTURE, Bundle, FILES)
        .await
        .err()
        .unwrap();
    assert!(err.to_string().contains("UnsupportedSchema"));
    Ok(())
}

#[tokio::test]
async fn offline_start_uses_cache() -> Result<()> {
    let local = tempfile::tempdir()?;
    install(local.path(), FIRST).await?;
    let paths = Paths::acquire(local.path())?;
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let offline = Url::parse(&format!("http://{}", listener.local_addr()?))?;
    drop(listener);
    assert_eq!(paths.patch_data(Some(&offline)).await?.version, FIRST);
    Ok(())
}

#[tokio::test]
async fn unchanged_start_only_checks_latest_and_capture_pins_patch() -> Result<()> {
    let local = tempfile::tempdir()?;
    {
        let paths = Paths::acquire(local.path())?;
        let patch = serve(
            &paths,
            FIRST,
            BUNDLE,
            Scanner,
            &["/api/manifest/latest", "/data", "/scanner"],
        )
        .await?;
        assert!(patch.scanner.is_some());
        assert!(!patch.dir.join(MODEL).exists());
        assert!(std::ptr::eq(
            patch,
            serve(&paths, SECOND, BUNDLE, Bundle, &[]).await?
        ));
    }
    let paths = Paths::acquire(local.path())?;
    assert_eq!(
        serve(&paths, FIRST, BUNDLE, Scanner, &["/api/manifest/latest"])
            .await?
            .version,
        FIRST
    );
    Ok(())
}

#[tokio::test]
async fn prune_only_owned_versions_and_recover_corrupt_active() -> Result<()> {
    let local = tempfile::tempdir()?;
    install(local.path(), FIRST).await?;
    let root = local.path().join("wuwakit/patches");
    let foreign = root.join("1.2.3-1");
    fs::create_dir(&foreign)?;
    fs::write(foreign.join(DATA), BUNDLE)?;
    #[cfg(unix)]
    std::os::unix::fs::symlink(&foreign, root.join("1.2.3-2"))?;
    install(local.path(), SECOND).await?;
    install(local.path(), THIRD).await?;
    assert!(!root.join(FIRST).exists());
    assert!(root.join(SECOND).is_dir());
    assert!(foreign.join(DATA).exists());
    #[cfg(unix)]
    assert!(root.join("1.2.3-2").is_symlink());
    let mut altered = BUNDLE.to_vec();
    altered.push(b' ');
    fs::write(root.join(THIRD).join(DATA), altered)?;
    let paths = Paths::acquire(local.path())?;
    assert_eq!(paths.patch_data(None).await?.version, SECOND);
    assert_eq!(
        Store::open(&paths).await?.versions().await?,
        (Some(SECOND.into()), None)
    );
    Ok(())
}

#[tokio::test]
async fn foreign_directory_is_not_replaced() -> Result<()> {
    let local = tempfile::tempdir()?;
    let root = local.path().join("wuwakit/patches");
    let foreign = root.join(FIRST);
    fs::create_dir_all(&foreign)?;
    fs::write(foreign.join(DATA), BUNDLE)?;
    let paths = Paths::acquire(local.path())?;
    let err = serve(&paths, FIRST, BUNDLE, Bundle, FILES)
        .await
        .err()
        .unwrap();
    assert!(err.to_string().contains("does not own"));
    assert_eq!(fs::read(foreign.join(DATA))?, BUNDLE);
    assert_eq!(fs::read_dir(&root)?.count(), 1);
    assert_eq!(Store::open(&paths).await?.versions().await?, (None, None));
    Ok(())
}

#[tokio::test]
async fn a_damaged_marker_does_not_block_a_reinstall() -> Result<()> {
    let local = tempfile::tempdir()?;
    install(local.path(), FIRST).await?;
    let root = local.path().join("wuwakit/patches");
    fs::write(root.join(FIRST).join(OWNER), "")?;
    install(local.path(), FIRST).await?;
    assert_eq!(fs::read(root.join(FIRST).join(OWNER))?, FIRST.as_bytes());
    Ok(())
}

#[tokio::test]
async fn replacing_a_patch_never_deletes_a_file_it_did_not_write() -> Result<()> {
    let local = tempfile::tempdir()?;
    install(local.path(), FIRST).await?;
    let root = local.path().join("wuwakit/patches");
    fs::write(root.join(FIRST).join(".tmp-personal-notes"), "notes")?;
    let paths = Paths::acquire(local.path())?;
    let all = ["/api/manifest/latest", "/data", "/scanner"];
    let patch = serve(&paths, FIRST, BUNDLE, Scanner, &all).await?;
    assert!(patch.scanner.is_some());
    let mut notes = Vec::new();
    for entry in fs::read_dir(&root)? {
        notes.extend(fs::read(entry?.path().join(".tmp-personal-notes")));
    }
    assert_eq!(notes, [b"notes"]);
    Ok(())
}

#[tokio::test]
async fn late_manifest_is_fetched_and_keeps_the_rollback_version() -> Result<()> {
    let local = tempfile::tempdir()?;
    install(local.path(), FIRST).await?;
    install(local.path(), SECOND).await?;
    let root = local.path().join("wuwakit/patches");
    fs::write(root.join(SECOND).join(".tmpAbC123"), "partial model")?;
    {
        let paths = Paths::acquire(local.path())?;
        let all = ["/api/manifest/latest", "/data", "/scanner"];
        let patch = serve(&paths, SECOND, BUNDLE, Scanner, &all).await?;
        assert!(patch.scanner.is_some());
        assert_eq!(
            Store::open(&paths).await?.versions().await?,
            (Some(SECOND.into()), Some(FIRST.into()))
        );
    }
    assert_eq!(fs::read_dir(&root)?.count(), 2);
    // A cleanup that stopped before its last step must not block a version.
    fs::create_dir(root.join(THIRD))?;
    install(local.path(), THIRD).await?;
    assert_eq!(fs::read_dir(&root)?.count(), 2);
    Ok(())
}

#[tokio::test]
async fn a_switch_that_stopped_halfway_is_undone() -> Result<()> {
    let local = tempfile::tempdir()?;
    install(local.path(), FIRST).await?;
    let root = local.path().join("wuwakit/patches");
    let aside = root.join(format!(".stage-{FIRST}-abc123-old"));
    fs::rename(root.join(FIRST), &aside)?;
    // Even when it cannot be moved back, cleanup keeps the only copy.
    prune(&root, FIRST, None)?;
    assert!(aside.is_dir());
    let paths = Paths::acquire(local.path())?;
    assert_eq!(paths.patch_data(None).await?.version, FIRST);
    assert!(root.join(FIRST).is_dir() && !aside.exists());
    Ok(())
}

#[test]
fn rejects_paths_and_insecure_urls() {
    for version in ["../4.0.8-1", "4.0.8-1/..", "C:\\bad", "4.0.8-0", "4.0.8-1."] {
        assert!(!valid_version(version));
    }
    for url in [
        "http://example.org",
        "file:///tmp/data",
        "http://localhost.example.org",
    ] {
        assert!(checked_url(url).is_err());
    }
}

#[tokio::test]
async fn crash_before_sqlite_switch_leaves_only_the_old_version_active() -> Result<()> {
    let local = tempfile::tempdir()?;
    install(local.path(), FIRST).await?;
    let paths = Paths::acquire(local.path())?;
    let root = paths.data.join("patches");
    let staged = root.join(".stage-4.0.8-3-abandoned");
    fs::create_dir(&staged)?;
    write(&staged.join(OWNER), THIRD.as_bytes())?;
    write(&staged.join(DATA), b"partial")?;
    let ready = root.join(SECOND);
    fs::create_dir(&ready)?;
    write(&ready.join(OWNER), SECOND.as_bytes())?;
    let mut info = index(&fs::read(root.join(FIRST).join(INDEX))?)?;
    info.version = SECOND.into();
    write(&ready.join(INDEX), &serde_json::to_vec(&info)?)?;
    write(&ready.join(DATA), BUNDLE)?;
    assert_eq!(paths.patch_data(None).await?.version, FIRST);
    assert!(!ready.exists());
    assert!(!staged.exists());
    Ok(())
}

#[tokio::test]
async fn failed_activation_keeps_cache_for_retry() -> Result<()> {
    let local = tempfile::tempdir()?;
    install(local.path(), FIRST).await?;
    install(local.path(), SECOND).await?;
    let paths = Paths::acquire(local.path())?;
    let db = tokio_rusqlite::rusqlite::Connection::open(paths.data.join("state.db"))?;
    db.execute_batch("CREATE TRIGGER full_disk BEFORE UPDATE OF active_version ON settings BEGIN SELECT RAISE(FAIL, 'full'); END;")?;
    let patch = serve(&paths, THIRD, BUNDLE, Bundle, FILES).await?;
    assert_eq!(patch.version, SECOND);
    assert_eq!(
        Store::open(&paths).await?.versions().await?,
        (Some(SECOND.into()), Some(FIRST.into()))
    );
    assert!(paths.data.join("patches").join(FIRST).exists());
    db.execute_batch("DROP TRIGGER full_disk")?;
    drop(paths);
    let paths = Paths::acquire(local.path())?;
    assert_eq!(
        serve(&paths, THIRD, BUNDLE, Bundle, &FILES[..1])
            .await?
            .version,
        THIRD
    );
    Ok(())
}
