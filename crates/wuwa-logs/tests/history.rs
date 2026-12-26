use std::{
    error::Error as _,
    fs::{self, File},
    io::Write,
    path::Path,
    sync::{Arc, Mutex},
    time::{Duration, SystemTime},
};
use tempfile::{TempDir, tempdir};
use wuwakit_logs::{Error, locate, log_url::latest};

const PLAIN: &str = include_str!("fixtures/client_log.txt");
const ENCODED: &[u8] = include_bytes!("fixtures/client_log_obfuscated.bin");
const CLIENT: &str = "Client/Saved/Logs/Client.log";
const WEB: &str = "Client/Binaries/Win64/ThirdParty/KrPcSdk_Global/KRSDKRes/KRSDKWebView/debug.log";
const HOST: &str = "aki-gm-resources-oversea.aki-game.net";

fn write(root: &Path, path: &str, data: impl AsRef<[u8]>) -> File {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut file = File::create(path).unwrap();
    file.write_all(data.as_ref()).unwrap();
    file
}

fn game(data: impl AsRef<[u8]>) -> TempDir {
    let dir = tempdir().unwrap();
    write(dir.path(), CLIENT, data);
    dir
}

#[test]
fn plain_and_obfuscated_select_last_match() {
    for data in [PLAIN.as_bytes(), ENCODED] {
        let dir = game(data);
        let history = latest(dir.path()).unwrap();
        let p = history.params();
        assert!(p.server_id == "1".repeat(32) && p.player_id == "0".repeat(9));
        assert!(p.record_id == "4".repeat(32) && p.resources_id == "3".repeat(32));
        assert!(p.lang == "en" && history.expose() == PLAIN.split('"').nth(3).unwrap());
    }
}

#[test]
fn launcher_and_open_logs_use_modification_time_then_client_priority() {
    let dir = tempdir().unwrap();
    let root = dir.path().join("Wuthering Waves Game");
    let client = write(&root, CLIENT, ENCODED);
    let web = write(
        &root,
        WEB,
        format!("{}\n", PLAIN.split('"').nth(1).unwrap()),
    );
    let time = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000_000);
    client.set_modified(time + Duration::from_secs(10)).unwrap();
    for (offset, expected) in [(20, "2"), (10, "4"), (0, "4")] {
        web.set_modified(time + Duration::from_secs(offset))
            .unwrap();
        assert!(latest(dir.path()).unwrap().params().record_id == expected.repeat(32));
    }
}

#[test]
fn truncated_tail_and_invalid_utf8_across_blocks() {
    let dir = game([]);
    let mut file = File::create(dir.path().join(CLIENT)).unwrap();
    file.set_len(32 * 1024 * 1024).unwrap();
    use std::io::{Seek, SeekFrom};
    file.seek(SeekFrom::End(0)).unwrap();
    file.write_all(&[0xff, 0xfe]).unwrap();
    let url = PLAIN.split('"').nth(1).unwrap();
    file.write_all(url.as_bytes()).unwrap();
    file.write_all(&vec![b' '; 65536 - 150]).unwrap();
    file.write_all(b"\nhttps://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html#/record?player_id=fake").unwrap();
    assert!(latest(dir.path()).unwrap().params().record_id == "2".repeat(32));
}

#[test]
fn half_written_url_falls_back_to_the_last_complete_one() {
    let cut = PLAIN.rfind("&resources_id=3").unwrap() + "&resources_id=3".len();
    let dir = game(&PLAIN[..cut]);
    assert!(latest(dir.path()).unwrap().params().record_id == "2".repeat(32));
}

#[test]
fn log_punctuation_is_not_part_of_the_url() {
    let url = PLAIN.split('"').nth(1).unwrap().replace("&platform=PC", "");
    for end in ["\\\"", ",", "}", "]", ")"] {
        let dir = game(format!("{url}{end}\n"));
        assert!(latest(dir.path()).unwrap().params().resources_id == "3".repeat(32));
    }
}

#[test]
fn rejects_unexpected_origins_and_incomplete_parameters() {
    for data in [
        String::new(),
        PLAIN.replace("https:", "http:"),
        PLAIN.replace(HOST, &format!("{HOST}@evil.example")),
        PLAIN.replace(HOST, &format!("{HOST}.evil.example")),
        PLAIN.replace(HOST, &format!("fake@{HOST}")),
        PLAIN.replace(HOST, &format!("{HOST}:8080")),
        PLAIN.replace("/record?", "/other?"),
        PLAIN.replace("lang=en", "lang="),
        PLAIN.replace("lang=en", "lang=en&lang=fr"),
    ] {
        let dir = game(data);
        assert!(matches!(latest(dir.path()), Err(Error::NoHistory)));
    }
}

#[test]
fn history_url_never_reaches_logs() {
    let capture = Arc::new(Mutex::new(Vec::new()));
    let output = capture.clone();
    let subscriber = tracing_subscriber::fmt()
        .without_time()
        .with_ansi(false)
        .with_max_level(tracing::Level::TRACE)
        .with_writer(move || Capture(output.clone()))
        .finish();
    tracing::subscriber::with_default(subscriber, || {
        let dir = game(PLAIN.replace("platform=PC", "token=fake-secret"));
        let history = latest(dir.path()).unwrap();
        tracing::info!(?history, params = ?history.params(), "capture active");
        assert!(format!("{history:#?}") == "[REDACTED]");
        assert!(format!("{:#?}", history.params()) == "[REDACTED]");
        let missing = tempdir().unwrap();
        let install = locate::game_folder(missing.path()).unwrap_err();
        let invalid = game(PLAIN.replace(HOST, "evil.example"));
        let no_history = latest(invalid.path()).unwrap_err();
        let unreadable = tempdir().unwrap();
        fs::create_dir_all(unreadable.path().join(CLIENT)).unwrap();
        let read = latest(unreadable.path()).unwrap_err();
        assert!(matches!(install, Error::InstallNotFound));
        assert!(matches!(no_history, Error::NoHistory));
        assert!(matches!(read, Error::ReadLog));
        for err in [install, no_history, read] {
            tracing::error!("{err} {err:?}");
            let mut cause = err.source();
            while let Some(source) = cause {
                tracing::error!("{source} {source:?}");
                cause = source.source();
            }
        }
    });
    let bytes = capture.lock().unwrap();
    let text = std::str::from_utf8(&bytes).unwrap();
    assert!(text.contains("capture active") && text.contains("ERROR"));
    for secret in [
        HOST,
        "https://",
        "player_id",
        "record_id",
        "fake-secret",
        "000000000",
        "11111111",
        "22222222",
        "33333333",
        "44444444",
    ] {
        assert!(!text.contains(secret));
    }
}

struct Capture(Arc<Mutex<Vec<u8>>>);
impl Write for Capture {
    fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().write(data)
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
