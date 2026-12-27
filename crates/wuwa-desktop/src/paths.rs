use std::{
    fs::{self, File, TryLockError},
    io,
    path::{Path, PathBuf},
    sync::Arc,
};

#[derive(Clone)]
pub struct Paths {
    pub data: PathBuf,
    _lock: Arc<File>,
    pub(crate) writes: tokio::sync::watch::Sender<()>,
    pub(crate) patch: Arc<tokio::sync::OnceCell<crate::patch_data::Patch>>,
}

impl Paths {
    pub fn acquire(local: &Path) -> io::Result<Self> {
        let data = local.join("wuwakit");
        fs::create_dir_all(&data)?;
        let lock = File::options()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(data.join("app.lock"))?;
        match lock.try_lock() {
            Ok(()) => Ok(Self {
                data,
                _lock: Arc::new(lock),
                writes: tokio::sync::watch::Sender::new(()),
                patch: Arc::default(),
            }),
            Err(TryLockError::WouldBlock) => Err(io::Error::new(
                io::ErrorKind::WouldBlock,
                "WuWaKit is already running.",
            )),
            Err(TryLockError::Error(error)) => Err(error),
        }
    }
}

#[test]
fn second_instance_is_refused() {
    let local = tempfile::tempdir().unwrap();
    let first = Paths::acquire(local.path()).unwrap();
    assert_eq!(first.data, local.path().join("wuwakit"));
    assert!(
        matches!(Paths::acquire(local.path()), Err(e) if e.kind() == io::ErrorKind::WouldBlock)
    );
    drop(first);
    Paths::acquire(local.path()).unwrap();
}
