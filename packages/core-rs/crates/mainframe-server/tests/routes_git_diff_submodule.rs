//! `GET /api/projects/:id/git/diff` for a submodule, whose content is the
//! commit it points at.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::path::Path;

use crate::git_fixture;
use crate::support;

use support::helpers::{get_json, init_repo, run_git};
use support::{TestServer, spawn_test_server};

fn head(repo: &Path) -> String {
    let out = std::process::Command::new("git")
        .args(["rev-parse", "HEAD"])
        .current_dir(repo)
        .output()
        .unwrap();
    String::from_utf8(out.stdout).unwrap().trim().to_string()
}

fn commit_in(repo: &Path) -> String {
    let identity = ["-c", "user.name=T", "-c", "user.email=t@t.com"];
    let commit = ["commit", "--allow-empty", "--no-gpg-sign", "-qm", "next"];
    run_git(repo, &[&identity[..], &commit[..]].concat());
    head(repo)
}

async fn sides(server: &TestServer, project: &str, query: &str) -> (String, String) {
    let path = format!("/api/projects/{project}/git/diff?file=lib{query}");
    let (_, body) = get_json(server, &path).await;
    let side = |name: &str| body["data"][name].as_str().unwrap().to_string();
    (side("original"), side("modified"))
}

fn pointer(sha: &str) -> String {
    format!("Subproject commit {sha}")
}

#[tokio::test]
async fn diff_shows_both_commits_of_a_changed_submodule() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "diff_shows_both_commits_of_a_changed_submodule",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let library = init_repo();
    let app = init_repo();
    let root = app.path();
    let before_submodule = head(root);
    let url = library.path().to_str().unwrap();
    let allow = "protocol.file.allow=always";
    run_git(root, &["-c", allow, "submodule", "add", "-q", url, "lib"]);
    run_git(root, &["commit", "-qm", "add lib"]);
    let old = head(&root.join("lib"));
    let id = server.create_project(root.to_str().unwrap()).await;

    let new = commit_in(&root.join("lib"));
    assert_eq!(
        sides(&server, &id, "").await,
        (pointer(&old), pointer(&new))
    );

    let added = format!("&base={before_submodule}");
    assert_eq!(
        sides(&server, &id, &added).await,
        (String::new(), pointer(&new))
    );

    // Without a checkout the index holds the only pointer there is.
    run_git(root, &["submodule", "-q", "deinit", "-f", "lib"]);
    assert_eq!(
        sides(&server, &id, "").await,
        (pointer(&old), pointer(&old))
    );
}
