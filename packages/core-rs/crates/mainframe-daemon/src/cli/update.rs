//! The `mainframe update` command.
//!
//! Self-updates a standalone install in place: picks a GitHub release, refuses
//! a downgrade unless `--force`, downloads the matching platform tarball,
//! checks that it unpacks to a standalone layout, and extracts it over the
//! install root with the system `tar`. Release selection and semver live in
//! `release` (pure, unit-tested); this module owns argv parsing, install-root
//! resolution, and the network and process orchestration.

mod error;
mod install;
mod release;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

pub(crate) use error::UpdateError;
use install::install_release;
use release::{
    GhRelease, assert_not_downgrade, asset_url, pick_release, release_tag, standalone_artifact_name,
};
use reqwest::StatusCode;
use serde::Deserialize;

const REPO: &str = "qlan-ro/mainframe";
const USER_AGENT: &str = "mainframe-updater";
/// The release listing is a small JSON document; a stalled API call should
/// fail rather than hang the command.
const API_TIMEOUT: Duration = Duration::from_secs(30);
/// The file whose presence marks a standalone install root.
const STANDALONE_MARKER: &str = "bin/mainframe-daemon";

/// Parsed `mainframe update` flags.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct UpdateOptions {
    version: Option<String>,
    include_prerelease: bool,
    force: bool,
    help: bool,
    dir: Option<String>,
}

fn parse_update_args(argv: &[String]) -> Result<UpdateOptions, UpdateError> {
    let mut opts = UpdateOptions::default();
    let mut i = 0;
    while i < argv.len() {
        match argv[i].as_str() {
            "--pre" | "--prerelease" => opts.include_prerelease = true,
            "--force" => opts.force = true,
            "-h" | "--help" => opts.help = true,
            flag @ ("--version" | "--dir") => {
                i += 1;
                let value = argv
                    .get(i)
                    .filter(|value| !value.starts_with('-'))
                    .cloned()
                    .ok_or_else(|| UpdateError::MissingValue(flag.to_string()))?;
                if flag == "--version" {
                    opts.version = Some(value);
                } else {
                    opts.dir = Some(value);
                }
            }
            other => return Err(UpdateError::UnknownArgument(other.to_string())),
        }
        i += 1;
    }
    Ok(opts)
}

/// Resolves the install root: `MAINFRAME_STANDALONE_ROOT` when it holds a
/// standalone layout, else the directory above the running binary's `bin/`.
fn resolve_install_root(
    env: &HashMap<String, String>,
    exe_path: &Path,
) -> Result<PathBuf, UpdateError> {
    if let Some(root) = env.get("MAINFRAME_STANDALONE_ROOT") {
        let candidate = PathBuf::from(root);
        if is_standalone_root(&candidate) {
            return Ok(candidate);
        }
    }

    if let Some(derived) = exe_path.parent().and_then(Path::parent)
        && is_standalone_root(derived)
    {
        return Ok(derived.to_path_buf());
    }

    Err(UpdateError::NoStandaloneInstall)
}

fn is_standalone_root(root: &Path) -> bool {
    root.join(STANDALONE_MARKER).is_file()
}

fn platform_name() -> &'static str {
    match std::env::consts::OS {
        "macos" => "darwin",
        other => other,
    }
}

fn arch_name() -> &'static str {
    match std::env::consts::ARCH {
        "aarch64" => "arm64",
        "x86_64" => "x64",
        other => other,
    }
}

pub(super) async fn run(argv: &[String]) -> Result<(), UpdateError> {
    let opts = parse_update_args(argv).inspect_err(|_| print_usage())?;
    if opts.help {
        print_usage();
        return Ok(());
    }

    let root = resolve_root(&opts)?;
    let artifact = standalone_artifact_name(platform_name(), arch_name())?;

    println!("  Checking for updates…");
    let releases = fetch_releases(opts.version.as_deref()).await?;
    let release = pick_release(&releases, opts.version.as_deref(), opts.include_prerelease)?;
    assert_not_downgrade(&release, crate::DAEMON_VERSION, opts.force)?;
    let url = asset_url(&release, &artifact)?;

    println!(
        "  Installing {} ({artifact}) -> {}",
        release.tag_name,
        root.display()
    );
    install_release(&url, &artifact, &root).await?;

    println!("\n  Updated to {}.", release.tag_name);
    println!("  Restart the daemon for the update to take effect.\n");
    Ok(())
}

fn resolve_root(opts: &UpdateOptions) -> Result<PathBuf, UpdateError> {
    if let Some(dir) = &opts.dir {
        return Ok(PathBuf::from(dir));
    }
    let env: HashMap<String, String> = std::env::vars().collect();
    let exe = std::env::current_exe().map_err(UpdateError::CurrentExe)?;
    resolve_install_root(&env, &exe)
}

// GitHub returns an array from `/releases` but a single object from
// `/releases/tags/<tag>`; untagged covers both response shapes.
#[derive(Deserialize)]
#[serde(untagged)]
enum ReleasesPayload {
    List(Vec<GhRelease>),
    Single(Box<GhRelease>),
}

async fn fetch_releases(version: Option<&str>) -> Result<Vec<GhRelease>, UpdateError> {
    let url = match version {
        Some(version) => {
            let tag = release_tag(version)
                .ok_or_else(|| UpdateError::NoSuchVersion(version.to_string()))?;
            format!("https://api.github.com/repos/{REPO}/releases/tags/{tag}")
        }
        None => format!("https://api.github.com/repos/{REPO}/releases?per_page=30"),
    };
    let request_failed = |source| UpdateError::GitHubRequest {
        url: url.clone(),
        source,
    };
    let client = mainframe_runtime::http::builder()
        .timeout(API_TIMEOUT)
        .build()
        .map_err(request_failed)?;
    let mut req = client.get(&url).header("User-Agent", USER_AGENT);
    if let Ok(token) = std::env::var("GITHUB_TOKEN") {
        req = req.header("Authorization", format!("Bearer {token}"));
    }
    let res = req.send().await.map_err(request_failed)?;
    match (res.status(), version) {
        (StatusCode::NOT_FOUND, Some(version)) => {
            return Err(UpdateError::NoSuchVersion(version.to_string()));
        }
        (status, _) if !status.is_success() => {
            return Err(UpdateError::GitHubStatus { status, url });
        }
        _ => {}
    }
    let payload: ReleasesPayload = res.json().await.map_err(UpdateError::GitHubDecode)?;
    Ok(match payload {
        ReleasesPayload::List(list) => list,
        ReleasesPayload::Single(release) => vec![*release],
    })
}

fn print_usage() {
    println!(
        "\n  mainframe update — upgrade the standalone daemon in place\n\n  Usage: mainframe update [--pre] [--version <tag>] [--dir <path>] [--force]\n\n    --pre              include pre-releases when picking the newest\n    --version <tag>    install a specific release tag (e.g. v2.0.0-rc.1)\n    --dir <path>       install root to unpack over (default: auto-detected)\n    --force            allow installing a release that is not newer than the current one\n"
    );
}

#[cfg(test)]
#[path = "update_tests.rs"]
mod tests;
