//! Multi-folder named-project Git and worktree route tests (#636).
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use reqwest::StatusCode;
use serde_json::{Value, json};

use crate::git_fixture;
use crate::support::helpers::{init_repo, run_git};
use crate::support::{TestServer, spawn_test_server};

fn canon(path: &std::path::Path) -> String {
    std::fs::canonicalize(path)
        .unwrap()
        .to_string_lossy()
        .into_owned()
}

fn init_branch_repo(branch: &str) -> tempfile::TempDir {
    let dir = init_repo();
    run_git(dir.path(), &["checkout", "-b", branch]);
    std::fs::write(dir.path().join("README.md"), format!("{branch}\n")).unwrap();
    run_git(dir.path(), &["add", "-A"]);
    run_git(dir.path(), &["commit", "-m", branch]);
    dir
}

async fn create_named_project(server: &TestServer, folders: &[&str]) -> String {
    let body: Value = reqwest::Client::new()
        .post(server.http_url("/api/projects/named"))
        .json(&json!({ "name": "Layout", "folders": folders }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    body["data"]["id"].as_str().expect("project id").to_owned()
}

async fn git_get(
    server: &TestServer,
    id: &str,
    route: &str,
    params: &[(&str, &str)],
) -> (StatusCode, Value) {
    let url = reqwest::Url::parse_with_params(
        &server.http_url(&format!("/api/projects/{id}/git/{route}")),
        params,
    )
    .unwrap();
    let res = reqwest::get(url).await.unwrap();
    let status = res.status();
    (status, res.json().await.unwrap())
}

async fn git_post(server: &TestServer, id: &str, route: &str, body: Value) -> (StatusCode, Value) {
    let res = reqwest::Client::new()
        .post(server.http_url(&format!("/api/projects/{id}/git/{route}")))
        .json(&body)
        .send()
        .await
        .unwrap();
    let status = res.status();
    (status, res.json().await.unwrap())
}

async fn assert_folder_reads(server: &TestServer, id: &str, print: &str, notes: &str) {
    let (status, body) = git_get(server, id, "branch", &[("folder", print)]).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["branch"], "layout-print");

    let (status, body) = git_get(server, id, "branches", &[("folder", print)]).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["current"], "layout-print");

    let (status, body) = git_get(server, id, "status", &[("folder", print)]).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["files"][0]["path"], "dirty.txt");

    let (status, body) = git_get(server, id, "checkout", &[("folder", print)]).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["branch"], "layout-print");
    assert_eq!(body["data"]["uncommitted"], 1);

    let (status, body) = git_get(server, id, "branch", &[("folder", notes)]).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["branch"], Value::Null);

    let (status, body) = git_get(server, id, "checkout", &[("folder", notes)]).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["isGitRepo"], false);
}

async fn assert_folder_mutations_and_rejections(
    server: &TestServer,
    id: &str,
    site: &str,
    print: &str,
    notes: &str,
    outside: &str,
) {
    let (status, _) = git_post(
        server,
        id,
        "branch",
        json!({ "name": "feat/print-only", "folder": print }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, _) = git_post(
        server,
        id,
        "checkout",
        json!({ "branch": "feat/print-only", "folder": print }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (_, site_branch) = git_get(server, id, "branch", &[]).await;
    assert_eq!(site_branch["data"]["branch"], "layout-site");
    let (_, print_branch) = git_get(server, id, "branch", &[("folder", print)]).await;
    assert_eq!(print_branch["data"]["branch"], "feat/print-only");

    for params in [
        vec![("folder", outside)],
        vec![("folder", "")],
        vec![("chatId", "c1"), ("folder", print)],
    ] {
        let (status, body) = git_get(server, id, "branch", &params).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{params:?}: {body}");
    }

    let put = reqwest::Client::new()
        .put(server.http_url(&format!("/api/projects/{id}/folders")))
        .json(&json!({ "folders": [site], "expectedFolders": [site, print, notes] }))
        .send()
        .await
        .unwrap();
    assert_eq!(put.status(), StatusCode::OK);

    let (status, _) = git_get(server, id, "branch", &[("folder", print)]).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn folder_scoped_git_reads_and_branch_ops_target_only_selected_folder() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "folder_scoped_git_reads_and_branch_ops_target_only_selected_folder",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let site_dir = init_branch_repo("layout-site");
    let print_dir = init_branch_repo("layout-print");
    let notes_dir = tempfile::tempdir().unwrap();
    let outside_dir = init_branch_repo("outside");
    let (site, print, notes, outside) = (
        canon(site_dir.path()),
        canon(print_dir.path()),
        canon(notes_dir.path()),
        canon(outside_dir.path()),
    );
    std::fs::write(print_dir.path().join("dirty.txt"), "draft\n").unwrap();

    let id = create_named_project(&server, &[&site, &print, &notes]).await;
    assert_folder_reads(&server, &id, &print, &notes).await;
    assert_folder_mutations_and_rejections(&server, &id, &site, &print, &notes, &outside).await;
}

async fn assert_worktree_as_folder(server: &TestServer, id: &str, site: &str, site_wt: &str) {
    for (dir, file) in [(site, "site.txt"), (site_wt, "wt.txt")] {
        std::fs::write(std::path::Path::new(dir).join(file), "draft\n").unwrap();
    }
    let (_, body) = git_get(server, id, "status", &[("folder", site_wt)]).await;
    assert_eq!(body["data"]["files"][0]["path"], "wt.txt", "{body}");

    let tree_state = &body["data"]["treeState"];
    let commit = json!({ "message": "from review", "folder": site_wt, "treeState": tree_state });
    let (status, body) = git_post(server, id, "commit", commit).await;
    assert_eq!(status, StatusCode::OK, "{body}");

    let (_, body) = git_get(server, id, "status", &[("folder", site_wt)]).await;
    assert_eq!(body["data"]["files"], json!([]));
    let (_, body) = git_get(server, id, "status", &[("folder", site)]).await;
    assert_eq!(body["data"]["files"][0]["path"], "site.txt");
}

async fn assert_worktree_folder_isolation(
    server: &TestServer,
    id: &str,
    print: &str,
    site_wt: &str,
    print_wt: &str,
) {
    let (status, body) = git_get(server, id, "worktrees", &[("folder", print)]).await;
    assert_eq!(status, StatusCode::OK);
    let listed = body["data"]["worktrees"].as_array().unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0]["path"], print_wt);
    assert_eq!(listed[0]["branch"], "refs/heads/wt/print");

    let (status, body) = git_get(
        server,
        id,
        "checkout",
        &[("folder", print), ("worktreePath", print_wt)],
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["branch"], "wt/print");

    let (status, _) = git_get(
        server,
        id,
        "checkout",
        &[("folder", print), ("worktreePath", site_wt)],
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, _) = git_post(
        server,
        id,
        "delete-worktree",
        json!({ "worktreePath": site_wt, "branchName": "wt/site", "folder": print }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, _) = git_post(
        server,
        id,
        "delete-worktree",
        json!({ "worktreePath": print_wt, "branchName": "wt/print", "folder": print }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn folder_scoped_worktrees_and_checkout_reject_cross_folder_paths() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "folder_scoped_worktrees_and_checkout_reject_cross_folder_paths",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let site_dir = init_branch_repo("layout-site");
    let print_dir = init_branch_repo("layout-print");
    let wt_parent = tempfile::tempdir().unwrap();
    let site_wt_path = wt_parent.path().join("site-wt");
    let print_wt_path = wt_parent.path().join("print-wt");
    run_git(
        site_dir.path(),
        &[
            "worktree",
            "add",
            "-b",
            "wt/site",
            site_wt_path.to_str().unwrap(),
        ],
    );
    run_git(
        print_dir.path(),
        &[
            "worktree",
            "add",
            "-b",
            "wt/print",
            print_wt_path.to_str().unwrap(),
        ],
    );
    let (site, print, site_wt, print_wt) = (
        canon(site_dir.path()),
        canon(print_dir.path()),
        canon(&site_wt_path),
        canon(&print_wt_path),
    );
    let id = create_named_project(&server, &[&site, &print]).await;

    assert_worktree_as_folder(&server, &id, &site, &site_wt).await;
    assert_worktree_folder_isolation(&server, &id, &print, &site_wt, &print_wt).await;
    assert!(!print_wt_path.exists());
    assert!(site_wt_path.exists());
}
