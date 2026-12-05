//! Release selection for `mainframe update`.
//!
//! Pure logic only — no I/O — so it can be unit-tested against hardcoded
//! expectations without a network or filesystem.

use std::cmp::Ordering;

use serde::Deserialize;

use super::UpdateError;

#[derive(Debug, Clone, Deserialize)]
pub(super) struct GhAsset {
    pub name: String,
    pub browser_download_url: String,
}

#[derive(Debug, Clone, Deserialize)]
pub(super) struct GhRelease {
    pub tag_name: String,
    #[serde(default)]
    pub prerelease: bool,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub assets: Vec<GhAsset>,
}

/// The release tag for a `--version` value: tags carry a leading `v`, which
/// the user may leave out. `None` when the value cannot be a tag, so it is
/// never interpolated into a GitHub API path.
pub(super) fn release_tag(version: &str) -> Option<String> {
    let valid = !version.is_empty()
        && version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_' | b'+'));
    if !valid {
        return None;
    }
    Some(if version.starts_with(|c: char| c.is_ascii_digit()) {
        format!("v{version}")
    } else {
        version.to_string()
    })
}

/// Maps the running platform to the release artifact filename it installs.
pub(super) fn standalone_artifact_name(platform: &str, arch: &str) -> Result<String, UpdateError> {
    let os = match platform {
        "darwin" => Some("darwin"),
        "linux" => Some("linux"),
        _ => None,
    };
    let cpu = match arch {
        "x64" => Some("x64"),
        "arm64" => Some("arm64"),
        _ => None,
    };
    match (os, cpu) {
        (Some(os), Some(cpu)) => Ok(format!("mainframe-daemon-{os}-{cpu}.tar.gz")),
        _ => Err(UpdateError::UnsupportedPlatform {
            platform: platform.to_string(),
            arch: arch.to_string(),
        }),
    }
}

/// Picks the release to install from a GitHub `/releases` list (newest
/// first): the one tagged `version`, else the newest stable release, or the
/// newest release of any kind with `include_prerelease`.
pub(super) fn pick_release(
    releases: &[GhRelease],
    version: Option<&str>,
    include_prerelease: bool,
) -> Result<GhRelease, UpdateError> {
    let published: Vec<&GhRelease> = releases.iter().filter(|r| !r.draft).collect();

    if let Some(version) = version {
        let norm = |t: &str| t.trim_start_matches('v').to_owned();
        return published
            .iter()
            .find(|r| norm(&r.tag_name) == norm(version))
            .map(|r| (*r).clone())
            .ok_or_else(|| UpdateError::NoSuchVersion(version.to_string()));
    }

    if let Some(newest) = published
        .iter()
        .find(|r| include_prerelease || !r.prerelease)
    {
        return Ok((*newest).clone());
    }

    Err(UpdateError::NoMatchingRelease {
        only_prereleases: published.iter().any(|r| r.prerelease),
    })
}

/// The download URL of `artifact` within a release.
pub(super) fn asset_url(release: &GhRelease, artifact: &str) -> Result<String, UpdateError> {
    release
        .assets
        .iter()
        .find(|a| a.name == artifact)
        .map(|a| a.browser_download_url.clone())
        .ok_or_else(|| UpdateError::MissingAsset {
            tag: release.tag_name.clone(),
            artifact: artifact.to_string(),
        })
}

struct SemVer<'a> {
    core: [u64; 3],
    prerelease: Vec<&'a str>,
}

/// Parses semver with an optional leading `v`, ignoring build metadata
/// (`+...`). A missing or non-numeric core segment reads as 0.
fn parse_semver(version: &str) -> SemVer<'_> {
    let version = version.trim_start_matches('v');
    let version = version
        .split_once('+')
        .map_or(version, |(version, _)| version);
    let (core, prerelease) = version.split_once('-').unwrap_or((version, ""));
    let mut nums = core.split('.').map(|n| n.parse::<u64>().unwrap_or(0));
    let mut next = || nums.next().unwrap_or(0);
    SemVer {
        core: [next(), next(), next()],
        prerelease: if prerelease.is_empty() {
            Vec::new()
        } else {
            prerelease.split('.').collect()
        },
    }
}

/// Semver precedence of `a` against `b`.
pub(super) fn compare_semver(a: &str, b: &str) -> Ordering {
    let (a, b) = (parse_semver(a), parse_semver(b));
    a.core.cmp(&b.core).then_with(
        || match (a.prerelease.is_empty(), b.prerelease.is_empty()) {
            (true, true) => Ordering::Equal,
            // A release outranks a prerelease of the same core version.
            (true, false) => Ordering::Greater,
            (false, true) => Ordering::Less,
            (false, false) => compare_prerelease(&a.prerelease, &b.prerelease),
        },
    )
}

/// Semver 11.4: identifiers compare pairwise, numeric ones numerically and
/// below alphanumeric ones; a shorter list of equal identifiers ranks lower.
fn compare_prerelease(a: &[&str], b: &[&str]) -> Ordering {
    let numeric = |id: &str| {
        id.bytes()
            .all(|b| b.is_ascii_digit())
            .then(|| id.parse::<u64>().ok())
            .flatten()
    };
    a.iter()
        .zip(b)
        .map(|(a, b)| match (numeric(a), numeric(b)) {
            (Some(a), Some(b)) => a.cmp(&b),
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (None, None) => a.cmp(b),
        })
        .find(|ordering| ordering.is_ne())
        .unwrap_or_else(|| a.len().cmp(&b.len()))
}

/// Refuses to install a release that isn't newer than `current_version`,
/// unless `force` is set.
pub(super) fn assert_not_downgrade(
    release: &GhRelease,
    current_version: &str,
    force: bool,
) -> Result<(), UpdateError> {
    if force || compare_semver(&release.tag_name, current_version).is_gt() {
        return Ok(());
    }
    Err(UpdateError::NotNewer {
        tag: release.tag_name.clone(),
        current: current_version.to_string(),
    })
}

#[cfg(test)]
#[path = "release_tests.rs"]
mod tests;
