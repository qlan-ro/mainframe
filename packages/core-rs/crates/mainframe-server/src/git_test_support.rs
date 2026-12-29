//! Real repositories for tests of what git does to a session.

use std::process::Command;

pub(crate) fn git(dir: &str, args: &[&str]) {
    let out = Command::new("git")
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

/// A repository at `dir` with one commit on `branch`.
pub(crate) fn repository(dir: &str, branch: &str) {
    git(dir, &["init", "-q", "-b", branch]);
    let identity = [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "-c",
        "commit.gpgsign=false",
    ];
    let commit = ["commit", "-q", "--allow-empty", "-m", "init"];
    git(dir, &[&identity[..], &commit].concat());
}
