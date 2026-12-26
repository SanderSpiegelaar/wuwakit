use std::{fmt, path::Path};
use tracing_appender::{
    non_blocking::WorkerGuard,
    rolling::{RollingFileAppender, Rotation},
};
use tracing_subscriber::EnvFilter;

pub struct Secret(String);

impl Secret {
    pub fn new(value: String) -> Self {
        Self(value)
    }
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("[REDACTED]")
    }
}

pub fn subscriber(
    dir: &Path,
    filter: EnvFilter,
) -> anyhow::Result<(impl tracing::Subscriber + Send + Sync, WorkerGuard)> {
    std::fs::create_dir_all(dir)?;
    let appender = RollingFileAppender::builder()
        .rotation(Rotation::DAILY)
        .filename_prefix("wuwakit")
        .max_log_files(7)
        .build(dir)?;
    let (writer, guard) = tracing_appender::non_blocking(appender);
    let subscriber = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_ansi(false)
        .with_writer(writer)
        .finish();
    Ok((subscriber, guard))
}

#[test]
fn secret_is_redacted_in_log_file() {
    let dir = tempfile::tempdir().unwrap();
    let (subscriber, guard) = subscriber(dir.path(), EnvFilter::new("info")).unwrap();
    let token = Secret::new("private-token".into());
    let history = Secret::new("https://example.org/?private-param".into());
    tracing::subscriber::with_default(subscriber, || tracing::info!(?token, ?history, "import"));
    drop(guard);
    let mut log = String::new();
    for file in dir.path().read_dir().unwrap() {
        log.push_str(&std::fs::read_to_string(file.unwrap().path()).unwrap());
    }
    assert!(log.contains("import"));
    assert_eq!(log.matches("[REDACTED]").count(), 2);
    assert!(!log.contains("private"));
}
