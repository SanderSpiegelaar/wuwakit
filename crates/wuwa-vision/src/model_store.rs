//! Single-file cache. Patch selection and rollback belong to the desktop.
use sha2::{Digest, Sha256};
use std::fmt::Write;
use std::{
    fs,
    io::{self, Read},
    path::Path,
    time::Duration,
};
use tempfile::NamedTempFile;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

// The English FP32 export is under 8 MiB. Bound both downloads and cache reads.
const MAX_BYTES: u64 = 32 * 1024 * 1024;

pub(crate) fn verified_bytes(path: &Path, sha256: &str) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "model too large",
        ));
    }
    let mut actual = String::with_capacity(64);
    for byte in Sha256::digest(&bytes) {
        write!(actual, "{byte:02x}").unwrap();
    }
    if !actual.eq_ignore_ascii_case(sha256) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "model SHA-256 mismatch",
        ));
    }
    Ok(bytes)
}

/// Reuse a verified file offline, or install one model into an existing directory.
/// Call on a blocking worker, with the destination inside the staged patch.
pub fn ensure(path: &Path, url: &str, sha256: &str) -> io::Result<()> {
    match verified_bytes(path, sha256) {
        Ok(_) => return Ok(()),
        Err(e)
            if matches!(
                e.kind(),
                io::ErrorKind::NotFound | io::ErrorKind::InvalidData
            ) => {}
        Err(e) => return Err(e),
    }
    let temp = download(path, url, sha256)?;
    // Same-directory atomic replacement, including on Windows. Never unlink the old file.
    temp.persist(path)?;
    Ok(())
}

fn download(path: &Path, url: &str, sha256: &str) -> io::Result<NamedTempFile> {
    let config = ureq::Agent::config_builder();
    #[cfg(test)]
    let config = config.proxy(None);
    let agent = config
        .https_only(url.starts_with("https://"))
        .max_redirects(if url.starts_with("https://") { 10 } else { 0 })
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        // 8 MB on a slow line. The size is limited too.
        .timeout_recv_body(Some(Duration::from_secs(15 * 60)))
        .build()
        .new_agent();
    let mut response = agent.get(url).call().map_err(io::Error::other)?;
    let mut temp = NamedTempFile::new_in(path.parent().unwrap_or(Path::new(".")))?;
    io::copy(
        &mut response.body_mut().as_reader().take(MAX_BYTES + 1),
        &mut temp,
    )?;
    temp.as_file().sync_all()?;
    verified_bytes(temp.path(), sha256)?;
    Ok(temp)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
        thread,
    };

    const OLD: &str = "cba06b5736faf67e54b07b561eae94395e774c517a7d910a54369e1263ccfbd4";
    const NEW: &str = "11507a0e2f5e69d5dfa40a62a1bd7b6ee57e6bcd85c67c9b8431b36fff21c437";

    fn serve(body: &'static str) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/model", listener.local_addr().unwrap());
        thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            for header in BufReader::new(&stream).lines() {
                if header.unwrap().is_empty() {
                    break;
                }
            }
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: 3\r\nConnection: close\r\n\r\n{body}"
            )
            .unwrap();
        });
        url
    }

    #[test]
    fn rejected_downloads_keep_previous_model() -> io::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("model.onnx");
        fs::write(&path, "old")?;
        for body in ["ne", "bad"] {
            assert!(ensure(&path, &serve(body), NEW).is_err());
            assert_eq!(verified_bytes(&path, OLD)?, b"old");
            assert_eq!(fs::read_dir(dir.path())?.count(), 1);
        }
        let error = crate::ocr::Ocr::load(&path, NEW).err().unwrap();
        assert_eq!(error.to_string(), "model SHA-256 mismatch");
        Ok(())
    }

    #[test]
    fn offline_restart_ignores_abandoned_download() -> io::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("model.onnx");
        ensure(&path, &serve("old"), OLD)?;
        // Simulate process exit after sync and verification but before persist.
        let staged = download(&path, &serve("new"), NEW)?
            .into_temp_path()
            .keep()?;
        assert_eq!(verified_bytes(&staged, NEW)?, b"new");
        ensure(&path, "offline", OLD)?;
        assert_eq!(fs::read(&path)?, b"old");
        ensure(&path, &serve("new"), NEW)?;
        assert_eq!(fs::read(&path)?, b"new");
        Ok(())
    }
}
