//! Throwaway repositories for continuation tests: a source "mac" checkout
//! and a destination "server" clone of it that shares its first commit.

use std::path::{Path, PathBuf};

use tokio::process::Command;

use super::ContinuationTarget;

pub(crate) async fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(args)
        .current_dir(dir)
        .output()
        .await
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?} failed: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

async fn configure(dir: &Path) {
    git(dir, &["config", "user.email", "test@test.com"]).await;
    git(dir, &["config", "user.name", "Test"]).await;
    git(dir, &["config", "commit.gpgsign", "false"]).await;
    git(dir, &["config", "core.autocrlf", "false"]).await;
    let hooks = dir.join(".git/hooks");
    git(dir, &["config", "core.hooksPath", &hooks.to_string_lossy()]).await;
}

pub(crate) async fn write(dir: &Path, path: &str, text: &str) {
    let file = dir.join(path);
    tokio::fs::create_dir_all(file.parent().unwrap())
        .await
        .unwrap();
    tokio::fs::write(file, text).await.unwrap();
}

/// Bytes zlib cannot shrink, so the bundle stays as large as the file.
pub(crate) fn incompressible(len: usize) -> Vec<u8> {
    let mut state = 0x9E37_79B9_7F4A_7C15_u64;
    (0..len.div_ceil(8))
        .flat_map(|_| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            state.to_le_bytes()
        })
        .collect()
}

pub(crate) struct Fixture {
    _dir: tempfile::TempDir,
    pub mac: PathBuf,
    pub server: PathBuf,
}

impl Fixture {
    /// `mac` has one commit with `a.txt`, `b.txt` and `.gitignore`; `server` clones it.
    pub async fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let mac = dir.path().join("mac");
        tokio::fs::create_dir(&mac).await.unwrap();
        git(&mac, &["init", "-q", "-b", "main"]).await;
        configure(&mac).await;
        write(&mac, "a.txt", "a\n").await;
        write(&mac, "b.txt", "b\n").await;
        write(&mac, ".gitignore", "local.env\n.worktrees/\n").await;
        git(&mac, &["add", "."]).await;
        git(&mac, &["commit", "-q", "-m", "base"]).await;
        let server = dir.path().join("server");
        git(
            dir.path(),
            &["clone", "-q", "--no-hardlinks", "mac", "server"],
        )
        .await;
        configure(&server).await;
        Self {
            _dir: dir,
            mac,
            server,
        }
    }

    pub fn target(&self, move_id: &str) -> ContinuationTarget {
        ContinuationTarget {
            repo_root: self.server.clone(),
            worktree_dir: ".worktrees".to_string(),
            move_id: move_id.to_string(),
        }
    }

    pub fn moved_path(&self, move_id: &str) -> PathBuf {
        self.server
            .join(".worktrees")
            .join(format!("move-{move_id}"))
    }
}

/// The refs, checkout state and config a continuation must leave alone.
pub(crate) async fn repo_state(dir: &Path) -> String {
    let index = tokio::fs::read(dir.join(".git/index")).await.unwrap();
    let refs = git(dir, &["for-each-ref"]).await;
    let status = git(
        dir,
        &[
            "--no-optional-locks",
            "status",
            "--porcelain=v2",
            "--branch",
        ],
    )
    .await;
    let config = tokio::fs::read_to_string(dir.join(".git/config"))
        .await
        .unwrap();
    let fetch_head = dir.join(".git/FETCH_HEAD").exists();
    format!("{refs}\n{status}\n{index:?}\n{config}\n{fetch_head}")
}
