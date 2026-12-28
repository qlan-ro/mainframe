//! Moves have to work with the Git that Apple's command line tools ship, 2.39.

use std::os::unix::fs::PermissionsExt;

use super::test_support::{Fixture, repo_state, write};
use super::*;

/// Fails on each option a newer Git added.
const OLD_GIT: &str = r#"#!/bin/sh
all=" $* "
case "$all" in
  *" --source="*) echo "error: unknown option \`source'" >&2; exit 129 ;;
  *" worktree list "*" -z "*) echo "error: unknown switch \`z'" >&2; exit 129 ;;
esac
PATH="$MAINFRAME_TEST_PATH" exec git "$@"
"#;

/// Runs whole tests again in a process that finds only the old Git.
#[tokio::test]
async fn a_move_needs_no_option_an_old_git_lacks() {
    let dir = tempfile::tempdir().unwrap();
    let shim = dir.path().join("git");
    tokio::fs::write(&shim, OLD_GIT).await.unwrap();
    std::fs::set_permissions(&shim, std::fs::Permissions::from_mode(0o755)).unwrap();
    let path = std::env::var("PATH").unwrap();
    let old = format!("{}:{path}", dir.path().display());
    let tests = [
        "continuation::tests::moves_unpushed_staged_unstaged_deleted_and_new_files_once",
        "continuation::tests::moves_a_session_running_in_a_linked_worktree",
        "continuation::files_tests::the_projects_own_worktrees_stay_behind_and_a_foreign_one_is_refused",
        "continuation::old_git_tests::an_arriving_path_that_would_start_a_filter_is_refused",
    ];
    let output = tokio::process::Command::new(std::env::current_exe().unwrap())
        .arg("--exact")
        .args(tests)
        .env("PATH", old)
        .env("MAINFRAME_TEST_PATH", path)
        .output()
        .await
        .unwrap();
    let report = String::from_utf8_lossy(&output.stdout);
    assert!(output.status.success(), "{report}");
    assert!(report.contains("4 passed"), "{report}");
}

/// Attributes only the source's own `info/attributes` turns off, so the
/// source prepares the move and the destination has to refuse it.
#[tokio::test]
async fn an_arriving_path_that_would_start_a_filter_is_refused() {
    for (attributes, path) in [
        (".gitattributes", "data.bin"),
        ("deep/er/.gitattributes", "deep/er/data.bin"),
    ] {
        let fx = Fixture::new().await;
        write(&fx.mac, ".git/info/attributes", "*.bin !filter\n").await;
        write(&fx.mac, attributes, "*.bin filter=evil\n").await;
        write(&fx.mac, path, "x\n").await;
        // What the destination has checked out decides nothing.
        write(&fx.server, ".gitattributes", "*.bin -filter\n").await;
        let advert = advertise_destination(&fx.server).await.unwrap();
        let prepared = prepare_continuation(&fx.mac, &advert, &[]).await.unwrap();
        let before = repo_state(&fx.server).await;

        let fingerprint = prepared.payload.manifest.fingerprint.clone();
        let target = fx.target("m1");
        let result = import_continuation(&target, &prepared.payload, &fingerprint).await;

        let refused = matches!(
            &result,
            Err(ContinuationError::UnsupportedEntry { path: found, kind: UnsupportedKind::Filtered })
                if found == path
        );
        assert!(refused, "{attributes}: {result:?}");
        assert!(!fx.moved_path("m1").exists());
        assert_eq!(repo_state(&fx.server).await, before);
    }
}
