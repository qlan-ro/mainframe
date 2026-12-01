//! Archive layout checks run before an update touches the install.

use super::*;

#[test]
fn accepts_the_daemon_binary_one_directory_below_the_archive_root() {
    let listing = "mainframe-daemon-darwin-arm64/\nmainframe-daemon-darwin-arm64/bin/\nmainframe-daemon-darwin-arm64/bin/mainframe-daemon\n";
    assert!(lists_standalone_layout(listing));
    assert!(lists_standalone_layout("./dist/bin/mainframe-daemon\n"));
}

#[test]
fn rejects_an_archive_without_the_daemon_binary_at_that_depth() {
    assert!(!lists_standalone_layout("bin/mainframe-daemon\n"));
    assert!(!lists_standalone_layout(
        "dist/nested/bin/mainframe-daemon\n"
    ));
    assert!(!lists_standalone_layout("dist/bin/other\n"));
    assert!(!lists_standalone_layout(""));
}

/// Packs `files` under `top/` the way `scripts/build-standalone.sh` does.
fn tarball(dir: &Path, top: &str, files: &[&str]) -> std::path::PathBuf {
    for file in files {
        let path = dir.join(top).join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"#!/bin/sh\n").unwrap();
    }
    let archive = dir.join("release.tar.gz");
    let status = std::process::Command::new("tar")
        .arg("-czf")
        .arg(&archive)
        .arg("-C")
        .arg(dir)
        .arg(top)
        .status()
        .unwrap();
    assert!(status.success());
    archive
}

#[tokio::test]
async fn verify_archive_accepts_a_standalone_release() {
    let dir = tempfile::tempdir().unwrap();
    let archive = tarball(
        dir.path(),
        "mainframe-daemon-darwin-arm64",
        &["bin/mainframe-daemon", "bin/mainframe"],
    );
    verify_archive(&archive).await.unwrap();
}

#[tokio::test]
async fn verify_archive_rejects_an_archive_without_the_daemon() {
    let dir = tempfile::tempdir().unwrap();
    let archive = tarball(dir.path(), "something-else", &["README.md"]);
    assert!(matches!(
        verify_archive(&archive).await.unwrap_err(),
        UpdateError::NotStandaloneArchive
    ));
}

#[tokio::test]
async fn verify_archive_rejects_a_truncated_download() {
    let dir = tempfile::tempdir().unwrap();
    let archive = tarball(
        dir.path(),
        "mainframe-daemon-linux-x64",
        &["bin/mainframe-daemon"],
    );
    let bytes = std::fs::read(&archive).unwrap();
    std::fs::write(&archive, &bytes[..bytes.len() / 2]).unwrap();
    assert!(matches!(
        verify_archive(&archive).await.unwrap_err(),
        UpdateError::TarStatus(_)
    ));
}
