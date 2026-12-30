//! Picks the official standalone daemon tarball built by
//! `scripts/build-standalone.sh` for this app's own version and checks it
//! against the SHA-256 digest GitHub publishes for the release asset. Anything
//! missing or unexpected fails closed.

use serde::Deserialize;
use sha2::{Digest, Sha256};

use super::error::WorkerError;

pub const REPO: &str = "qlan-ro/mainframe";
pub const MAX_ARCHIVE_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Arch {
    X64,
    Arm64,
}

impl Arch {
    pub fn parse(raw: &str) -> Result<Self, WorkerError> {
        match raw {
            "x64" => Ok(Self::X64),
            "arm64" => Ok(Self::Arm64),
            _ => Err(WorkerError::UnsupportedHost),
        }
    }

    pub fn asset_name(self) -> &'static str {
        match self {
            Self::X64 => "mainframe-daemon-linux-x64.tar.gz",
            Self::Arm64 => "mainframe-daemon-linux-arm64.tar.gz",
        }
    }
}

/// A version string that is safe to place in a URL and a remote path.
pub fn validate_version(version: &str) -> Result<(), WorkerError> {
    let ok = (1..=64).contains(&version.len())
        && version.starts_with(|c: char| c.is_ascii_digit())
        && version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'+'));
    if ok {
        Ok(())
    } else {
        Err(WorkerError::ReleaseNotFound(
            version.chars().take(64).collect(),
        ))
    }
}

pub fn release_api_url(version: &str) -> String {
    format!("https://api.github.com/repos/{REPO}/releases/tags/v{version}")
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    #[serde(default)]
    draft: bool,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    size: u64,
    browser_download_url: String,
    digest: Option<String>,
}

/// The asset to download, with the digest it must match.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PinnedAsset {
    pub url: String,
    pub size: u64,
    pub sha256: String,
}

pub fn pin_asset(metadata: &[u8], version: &str, arch: Arch) -> Result<PinnedAsset, WorkerError> {
    let release: Release =
        serde_json::from_slice(metadata).map_err(|_| WorkerError::ReleaseUnverifiable)?;
    if release.tag_name != format!("v{version}") || release.draft {
        return Err(WorkerError::ReleaseNotFound(version.to_string()));
    }
    let asset = release
        .assets
        .into_iter()
        .find(|asset| asset.name == arch.asset_name())
        .ok_or_else(|| WorkerError::ReleaseNotFound(version.to_string()))?;
    let expected_url = format!(
        "https://github.com/{REPO}/releases/download/v{version}/{}",
        arch.asset_name()
    );
    let sha256 = asset
        .digest
        .as_deref()
        .and_then(|digest| digest.strip_prefix("sha256:"))
        .filter(|hex| is_sha256_hex(hex))
        .ok_or(WorkerError::ReleaseUnverifiable)?;
    if asset.browser_download_url != expected_url
        || asset.size == 0
        || asset.size > MAX_ARCHIVE_BYTES
    {
        return Err(WorkerError::ReleaseUnverifiable);
    }
    Ok(PinnedAsset {
        url: asset.browser_download_url,
        size: asset.size,
        sha256: sha256.to_string(),
    })
}

/// Accepts the downloaded bytes only when size and digest both match.
pub fn verify_archive(pinned: &PinnedAsset, bytes: &[u8]) -> Result<(), WorkerError> {
    if bytes.len() as u64 != pinned.size {
        return Err(WorkerError::DigestMismatch);
    }
    if sha256_hex(bytes) != pinned.sha256 {
        return Err(WorkerError::DigestMismatch);
    }
    Ok(())
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

pub fn is_sha256_hex(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

#[cfg(test)]
#[path = "release_tests.rs"]
mod tests;
