//! Downloads a release tarball, checks it, and unpacks it over the install
//! root with the system `tar`.

use std::path::Path;
use std::time::Duration;

use tokio::io::AsyncWriteExt;

use super::{STANDALONE_MARKER, USER_AGENT, UpdateError};

/// A download has no total deadline (the tarball size and link speed vary),
/// but a connection that stops delivering bytes fails.
const DOWNLOAD_CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
const DOWNLOAD_READ_TIMEOUT: Duration = Duration::from_secs(60);

pub(super) async fn install_release(
    url: &str,
    artifact: &str,
    root: &Path,
) -> Result<(), UpdateError> {
    let tmp_dir = std::env::temp_dir().join(format!("mainframe-update-{}", nanoid::nanoid!(8)));
    tokio::fs::create_dir_all(&tmp_dir)
        .await
        .map_err(UpdateError::TempDir)?;
    let tarball = tmp_dir.join(artifact);

    let result = async {
        download_tarball(url, &tarball).await?;
        verify_archive(&tarball).await?;
        extract_over(&tarball, root).await
    }
    .await;

    if let Err(error) = tokio::fs::remove_dir_all(&tmp_dir).await {
        tracing::warn!(%error, path = %tmp_dir.display(), "failed to remove update staging directory");
    }
    result
}

/// Streams the tarball to `dest` instead of holding it in memory.
async fn download_tarball(url: &str, dest: &Path) -> Result<(), UpdateError> {
    let failed = |source| UpdateError::Download {
        url: url.to_string(),
        source,
    };
    let mut res = mainframe_runtime::http::builder()
        .connect_timeout(DOWNLOAD_CONNECT_TIMEOUT)
        .read_timeout(DOWNLOAD_READ_TIMEOUT)
        .build()
        .map_err(failed)?
        .get(url)
        .header("User-Agent", USER_AGENT)
        .send()
        .await
        .map_err(failed)?;
    if !res.status().is_success() {
        return Err(UpdateError::DownloadStatus {
            status: res.status(),
            url: url.to_string(),
        });
    }
    let write_failed = |source| UpdateError::WriteTarball {
        path: dest.display().to_string(),
        source,
    };
    let mut file = tokio::fs::File::create(dest).await.map_err(write_failed)?;
    while let Some(chunk) = res
        .chunk()
        .await
        .map_err(|source| UpdateError::DownloadRead {
            url: url.to_string(),
            source,
        })?
    {
        file.write_all(&chunk).await.map_err(write_failed)?;
    }
    file.flush().await.map_err(write_failed)
}

/// Lists the archive before anything touches the install: a truncated or
/// corrupt download fails here, and so does an archive that would not unpack
/// to a standalone layout under `--strip-components=1`.
async fn verify_archive(tarball: &Path) -> Result<(), UpdateError> {
    let output = tokio::process::Command::new("tar")
        .arg("-tzf")
        .arg(tarball)
        .output()
        .await
        .map_err(UpdateError::TarSpawn)?;
    if !output.status.success() {
        return Err(UpdateError::TarStatus(output.status));
    }
    if lists_standalone_layout(&String::from_utf8_lossy(&output.stdout)) {
        Ok(())
    } else {
        Err(UpdateError::NotStandaloneArchive)
    }
}

/// True when a `tar -t` listing holds the standalone marker one directory
/// below the archive root.
fn lists_standalone_layout(listing: &str) -> bool {
    listing.lines().any(|entry| {
        entry
            .trim_start_matches("./")
            .split_once('/')
            .is_some_and(|(_top, rest)| rest == STANDALONE_MARKER)
    })
}

async fn extract_over(tarball: &Path, root: &Path) -> Result<(), UpdateError> {
    let status = tokio::process::Command::new("tar")
        .arg("-xzf")
        .arg(tarball)
        .arg("-C")
        .arg(root)
        .arg("--strip-components=1")
        .status()
        .await
        .map_err(UpdateError::TarSpawn)?;
    if !status.success() {
        return Err(UpdateError::TarStatus(status));
    }
    Ok(())
}

#[cfg(test)]
#[path = "install_tests.rs"]
mod tests;
